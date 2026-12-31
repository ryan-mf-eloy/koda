import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn as spawnPty } from 'node-pty';
import { createIdGenerator, realClock, type Clock } from '../../kernel';
import type { ExecRequest } from '../../../../test/fake-ssh';
import {
  HELPER,
  hasPowerShell as pwshIsThere,
  hasWine as wineIsThere,
  runner,
  startProgram,
} from '../../../../test/fake-windows';
import type { HostBuilds } from '../install';
import { SCHEDULER } from '../install/boot/windows';
import type { HostDriver, HostLink } from '../ports';
import { WINDOWS_COMMAND, windowsLine } from '../script';
import { fakeLink } from '../ssh/testing';
import { openWindowsDriver, type OpenWindowsOptions } from './driver';
import { HELPER_LINE } from './launch';

/**
 * A Windows host on this computer. The scripts of Koda run in PowerShell 7 and the helper in wine,
 * with `Z:\` for the root of this file system. A few functions are said in another way here: what
 * is left out is only seen on a real host (`*.ssh-win.ts`).
 */

/** `C:\\…` on this host is `Z:\\…`, and `/…` for the programs of this computer. */
export const windowsName = (path: string) => 'Z:' + path.replaceAll('/', '\\');
export const ownName = (path: string) => path.replace(/^[Zz]:/, '').replaceAll('\\', '/');

const STAT = `function Started([int]$id){ try{ $line=[IO.File]::ReadAllText("/proc/$id/stat"); ($line.Substring($line.LastIndexOf(')')+2).Split(' '))[19]+'0000' }catch{ '' } }`;
const ASK = `function Started([int]$id){ $said=('{"pid":'+$id+'}') | & '${runner}' '${HELPER}' proc | ConvertFrom-Json; if($said.created){ [string]$said.created }else{ '' } }`;
const PARENTS = `function Parents {
  $of=@{}
  foreach($one in [IO.Directory]::GetDirectories('/proc')){
    if($one -notmatch '^/proc/(\\d+)$'){ continue }
    $number=[int]$Matches[1]
    try{ $line=[IO.File]::ReadAllText("$one/stat"); $of[$number]=[int]$line.Substring($line.LastIndexOf(')')+2).Split(' ')[1] }catch{}
  }
  $of
}
`;
/** Two questions that only Windows answers, in the form that it answers them. */
const PORTS = `function Get-NetTCPConnection { param([string]$State,$ErrorAction) [pscustomobject]@{LocalAddress='127.0.0.1';LocalPort=[uint16]4321;OwningProcess=[uint32]77} }
function Get-CimInstance { param($ClassName,$Property) [pscustomobject]@{ProcessId=[uint32]77;ParentProcessId=[uint32]70;Name='node.exe'}; [pscustomobject]@{ProcessId=[uint32]70;ParentProcessId=[uint32]4;Name='cmd.exe'} }
`;
const DOOR = `function Open-Door([string]$name){ New-Object IO.Pipes.NamedPipeServerStream $name,'InOut',1,'Byte','Asynchronous' }
function By-Leaving([string]$name,[string]$line){ throw 'koda-denied' }
function By-Task([string]$name,[string]$line){ if($env:KODA_TEST_STAYS){ throw 'koda-denied' }; & /bin/sh -c ('setsid pwsh '+$line.Replace('-WindowStyle Hidden ','')+' </dev/null >/dev/null 2>&1 &') }
function Is-Gone([int]$id,[string]$name){ $false }
function End-Task([string]$name){}
function By-Wmi([string]$name,[string]$line){ throw 'koda-not_detachable' }
$r=ConvertFrom-Json (Read-Text $kodaIn)
$own=@{}`;

/** The scheduler is one of Windows, so here it is the folder `tasks` of the profile. */
const FAKE_SCHEDULER = `$tasks=Join-Path (Native $env:USERPROFILE) 'tasks'
function Add-Task([string]$name,[string]$line,[string]$who,[bool]$atStart){
  if($atStart -and (Test-Path (Join-Path (Native $env:USERPROFILE) 'no-s4u'))){ throw 'Access is denied.' }
  $null=New-Item -ItemType Directory -Force $tasks
  [IO.File]::WriteAllText((Join-Path $tasks $name),"$atStart|$who|$line")
}
function Find-Task([string]$name){ Get-Item -LiteralPath (Join-Path $tasks $name) -ErrorAction SilentlyContinue }
function Starts-At-Boot([string]$name){ [IO.File]::ReadAllText((Join-Path $tasks $name)).StartsWith('True|') }
function Drop-Task([string]$name){ [IO.File]::Delete((Join-Path $tasks $name)) }
function Who-Am-I { 'PC\\ana' }
`;

/** The same script for this computer. A script in a script is changed as well. */
function here(script: string, first: boolean): string {
  return (script.includes('Get-NetTCPConnection') ? PORTS : '')
    .concat(script)
    .replace(
      'function Native([string]$path){ $path }',
      `function Native([string]$path){ ($path -replace '^[Zz]:','').Replace('\\','/') }`,
    )
    .replace(
      'function Wire([string]$path){ $path }',
      `function Wire([string]$path){ if($path.StartsWith('/')){ $path='Z:'+$path }; $path.Replace('/','\\') }`,
    )
    .replace(SCHEDULER, () => FAKE_SCHEDULER)
    .replace(/function Own-Sid .*/, "function Own-Sid { 'S-1-5-21-1-1-1-1000' }")
    .replace(/function Started.*/, () => (first ? ASK : STAT))
    .replace(/function Parents \{[^]*?\n\}\n/, () => PARENTS)
    .replaceAll('Micros $child.StartTime', 'Started $child.Id')
    .replace(/\$owner=\$kodaIn[^\n]*\n[^\n]*exit 96\}\n/, '')
    .replace(
      / & \{ \$ErrorActionPreference='Continue'; & "\$\(\[Env[^\n]*/,
      ' & /bin/ln -s -- $target $path',
    )
    .replace(/function Open-Door[\s\S]*?\$own=@\{\}/, () => DOOR)
    .replace("$start.FileName=$path\n  $start.Arguments='selftest'", () =>
      [`$start.FileName='${runner}'`, `$start.Arguments='"'+$path+'" selftest'`].join('\n'),
    )
    .replace(/'\d+:([A-Za-z0-9+/=]+):[0-9A-F]{64}\n'/g, (_, text: string) => {
      const inner = Buffer.from(text, 'base64').toString('utf8');
      return `'${windowsLine(here(inner, first))}'`;
    });
}

const TASKKILL = `#!/bin/sh
force=; for a; do case $a in /F) force=1;; [0-9]*) pid=$a;; esac; done
[ "$force" ] || { echo 'could not be terminated' >&2; exit 1; }
tree() { for one in $(cat /proc/$1/task/*/children 2>/dev/null); do tree "$one"; done; echo "$1"; }
kill -9 $(tree "$pid") 2>/dev/null
`;

/**
 * The stand-in for a Windows host asks Linux for what Windows would say: `/proc` for the start time
 * and the children of a process, `setsid` for a scheduled task. Its other half, the desktop, is the
 * same code everywhere.
 */
export const hasPowerShell = process.platform === 'linux' && pwshIsThere;
export const hasWine = hasPowerShell && wineIsThere;

export interface FakeWindows {
  link: HostLink;
  driver: HostDriver;
  /** The profile folder, as this computer says it. */
  home: string;
  /** What each request ran: the words of the helper, or the script. */
  ran: string[];
  /** The texts that went over the link to a command, in order. */
  host: Awaited<ReturnType<typeof fakeLink>>['host'];
  open(link?: HostLink, more?: Partial<OpenWindowsOptions>): Promise<HostDriver>;
  close(): Promise<void>;
}

/** A Koda that brings the supervisor and `koda-hook.exe`, and nothing else. */
export function buildsOf(helper: string): Pick<HostBuilds, 'manifest' | 'helper'> {
  const files = { kodaWinsup: helper, kodaHook: join(dirname(helper), 'koda-hook.exe') };
  const pin = (file: string) => {
    const bytes = readFileSync(file);
    return { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  };
  const pins = { kodaWinsup: pin(files.kodaWinsup), kodaHook: pin(files.kodaHook) };
  return {
    manifest: { hostHelpers: { 'win32-x64': pins } } as HostBuilds['manifest'],
    helper: (_, name) =>
      Promise.resolve(createReadStream(name === 'kodaHook' ? files.kodaHook : files.kodaWinsup)),
  };
}

/** The commands of a Windows computer for a fake SSH server, with a profile folder of its own. */
export async function windowsSystem(
  tier: 'winsup' | 'powershell',
  more: Record<string, string> = {},
) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'koda-win-')));
  const home = join(base, 'ada');
  const bin = join(base, 'bin');
  await mkdir(join(home, 'AppData', 'Local', 'Temp'), { recursive: true });
  await mkdir(join(home, 'AppData', 'Roaming'));
  await mkdir(bin);
  await writeFile(join(bin, 'icacls.exe'), '#!/bin/sh\nexit 0\n');
  await writeFile(join(bin, 'cmd.exe'), '#!/bin/sh\nsleep 1\n');
  await writeFile(join(bin, 'taskkill.exe'), TASKKILL);
  for (const name of ['icacls.exe', 'cmd.exe', 'taskkill.exe']) await chmod(join(bin, name), 0o755);
  const ran: string[] = [];

  const env = {
    PATH: `${bin}:${process.env['PATH'] ?? ''}`,
    USERPROFILE: windowsName(home),
    APPDATA: windowsName(join(home, 'AppData', 'Roaming')),
    LOCALAPPDATA: windowsName(join(home, 'AppData', 'Local')),
    PROCESSOR_ARCHITECTURE: 'AMD64',
    // PowerShell on this computer asks for a library otherwise.
    DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: '1',
    POWERSHELL_TELEMETRY_OPTOUT: '1',
    // A named pipe is a socket in this folder here, and the name of a socket has a limit.
    TMPDIR: '/tmp',
    ...more,
  };

  /** A console takes its script from the keyboard, so it is changed before it is typed. */
  function console(request: ExecRequest): true {
    const { stream } = request;
    const terminal = spawnPty('/bin/sh', ['-c', request.command], {
      ...{ name: 'xterm-256color', cols: 80, rows: 24, cwd: home },
      env: { ...process.env, ...env },
    });
    terminal.onData((text) => void stream.write(text));
    let held = '';
    let state: 'script' | 'typing' | 'keys' = 'script';
    stream.on('data', (chunk: Buffer) => {
      if (state === 'keys') return terminal.write(chunk.toString('utf8'));
      held += chunk.toString('utf8');
      const end = held.indexOf('\r');
      if (state === 'typing' || end === -1) return;
      state = 'typing';
      const script = Buffer.from(held.split(':')[1] ?? '', 'base64').toString('utf8');
      ran.push(script);
      held = windowsLine(here(script, tier === 'winsup')).trimEnd() + held.slice(end);
      realClock.setTimer(2_500, type);
    });
    // The terminal of this computer holds 4,096 characters, and nobody reads them yet.
    function type() {
      terminal.write(held.slice(0, 1_000));
      held = held.slice(1_000);
      if (held === '') state = 'keys';
      else realClock.setTimer(30, type);
    }
    let over = false;
    terminal.onExit(({ exitCode }) => {
      over = true;
      request.exit(exitCode);
    });
    void request.closed.then(() => {
      if (!over) terminal.kill('SIGHUP');
    });
    return true;
  }

  function serve(request: ExecRequest): boolean {
    if (request.command !== WINDOWS_COMMAND) return false;
    if (request.pty) return console(request);
    const { stream } = request;
    let held = Buffer.alloc(0);
    const first = (chunk: Buffer) => {
      held = Buffer.concat([held, chunk]);
      const end = held.indexOf(10);
      if (end === -1) return;
      stream.off('data', first);
      stream.pause();
      begin(held.subarray(0, end).toString('latin1'), held.subarray(end + 1));
    };
    stream.on('data', first);
    function begin(line: string, rest: Buffer) {
      const script = Buffer.from(line.split(':')[1] ?? '', 'base64').toString('utf8');
      const words = script.startsWith(HELPER_LINE)
        ? (script.slice(HELPER_LINE.length).split('\n')[0] ?? '')
        : undefined;
      ran.push(words ?? script);
      const child = startProgram(words, request.command, { cwd: home, env });
      child.stdin.on('error', () => undefined);
      if (words === undefined) child.stdin.write(windowsLine(here(script, tier === 'winsup')));
      if (rest.length) child.stdin.write(rest);
      stream.pipe(child.stdin);
      child.stdout.on('data', (chunk: Buffer) => void stream.write(chunk));
      child.stderr.on('data', (chunk: Buffer) => request.stderr.write(chunk));
      child.on('error', () => request.exit(127));
      child.on('close', (code) => request.exit(code));
      void request.closed.then(() => child.stdin.end());
    }
    return true;
  }

  await writeFile(join(bin, 'powershell.exe'), '#!/bin/sh\nexec pwsh "$@"\n', { mode: 0o755 });
  const close = () => rm(base, { recursive: true, force: true });
  return { home, env, ran, serve, close };
}

export async function fakeWindows(
  tier: 'winsup' | 'powershell',
  options: { clock?: Clock; env?: Record<string, string> } = {},
): Promise<FakeWindows> {
  const { clock = realClock } = options;
  const { home, env, ran, serve, close } = await windowsSystem(tier, options.env);
  const fake = await fakeLink({ platform: 'windows', home, env, handlers: [serve] });
  /** The file transfer of this computer knows no drive. */
  const link: HostLink = {
    ...fake.link,
    async sftp() {
      const sftp = await fake.link.sftp();
      return new Proxy(sftp, {
        get(target, name) {
          const value: unknown = Reflect.get(target, name);
          if (typeof value !== 'function') return value;
          return (...args: unknown[]): unknown =>
            Reflect.apply(
              value,
              target,
              args.map((one) => (typeof one === 'string' ? one.replace(/^\/[Zz]:/, '') : one)),
            );
        },
      });
    },
  };
  const ids = createIdGenerator(clock);
  const builds = tier === 'winsup' ? buildsOf(HELPER) : undefined;
  const open: FakeWindows['open'] = (over = link, more = {}) =>
    openWindowsDriver(
      over,
      { clock, ids, builds },
      { open: [], trashDays: 7, signal: new AbortController().signal, ...more },
    );
  return {
    ...{ link, home, ran, open, host: fake.host },
    driver: await open(),
    async close() {
      await fake.close();
      await close();
    },
  };
}
