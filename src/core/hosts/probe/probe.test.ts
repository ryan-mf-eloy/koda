import { mkdir, mkdtemp, readdir, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { realClock } from '../../kernel';
import type { ExecHandler } from '../../../../test/fake-ssh';
import { fakeLink } from '../ssh/testing';
import { WINDOWS_COMMAND } from '../script';
import { fakeWindows, hasPowerShell, windowsName } from '../windows/testing';
import { readFacts } from './facts';
import { detectPlatform, probeHost } from '.';

const mac = process.platform === 'darwin';
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});
async function open(options: Parameters<typeof fakeLink>[0] = {}) {
  const fake = await fakeLink(options);
  closers.push(fake.close);
  return fake;
}

/** A host whose login programs are these scripts. */
async function programs(scripts: Readonly<Record<string, string>>) {
  const home = await mkdtemp(join(tmpdir(), 'koda-probe-home-'));
  const bin = join(home, 'bin');
  await mkdir(bin);
  await mkdir(join(home, 'tmp'));
  for (const [name, text] of Object.entries(scripts))
    await writeFile(join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  // Only a login shell reads this file, as on a computer whose tools were set up in it.
  await writeFile(
    join(home, '.profile'),
    `PATH="${bin}:/usr/bin:/bin:/usr/sbin"\nexport XDG_CONFIG_HOME=/srv/config\n`,
  );
  return { home, bin, env: { SHELL: '/bin/sh', TMPDIR: join(home, 'tmp') } };
}

const says =
  (
    match: (command: string) => boolean,
    output: string,
    { stderr = '', code = 0 } = {},
  ): ExecHandler =>
  ({ command, stream, stderr: errors, exit }) => {
    if (!match(command)) return false;
    stream.resume();
    if (stderr) errors.write(stderr);
    stream.write(output);
    exit(code);
    return true;
  };
const posix = (command: string) => command === '/bin/sh -s';
const windows = (command: string) => command === WINDOWS_COMMAND;

describe('the platform of a host', () => {
  it('L24b AC 49: finds a POSIX host with one fixed command, past what a login file prints', async () => {
    const { link, host } = await open({ home: (await programs({})).home });
    // The host is this computer.
    const system = mac ? 'Darwin' : 'Linux';
    expect(await detectPlatform(link, realClock)).toEqual({ platform: 'posix', system });
    expect(host.log.commands.map(({ command }) => command)).toEqual(['/bin/sh -s']);
    const noisy = await open({
      handlers: [says(posix, 'Welcome!\nkoda-ok windows no\r\nkoda-ok posix Darwin\r\n')],
    });
    expect(await detectPlatform(noisy.link, realClock)).toEqual({
      platform: 'posix',
      system: 'Darwin',
    });
  });

  it('L24b AC 49: sends no POSIX command to a server that says it is Windows', async () => {
    const { link, host } = await open({
      ident: 'OpenSSH_for_Windows_9.5',
      handlers: [says(windows, 'koda-ok windows 10.0.20348.0\r\n')],
    });
    expect(await detectPlatform(link, realClock)).toEqual({
      platform: 'windows',
      system: '10.0.20348.0',
    });
    expect(host.log.commands.map(({ command }) => command)).toEqual([WINDOWS_COMMAND]);
  });

  it('L24b AC 49: tries Windows when the POSIX command does not answer, whatever the server is', async () => {
    const { link } = await open({
      handlers: [
        says(posix, '', { stderr: 'The system cannot find the path specified.', code: 1 }),
        says(windows, 'koda-ok windows 10.0.26100.0'),
      ],
    });
    expect((await detectPlatform(link, realClock)).platform).toBe('windows');
  });

  it('L24b AC 49: names what it found when it is neither, and leaves it alone', async () => {
    const { link, host } = await open({
      ident: 'Cisco-1.25',
      handlers: [says(() => true, '', { stderr: '\u001b[1m% Invalid input\u0007\n', code: 1 })],
    });
    await expect(detectPlatform(link, realClock)).rejects.toMatchObject({
      code: 'host.unsupported_platform',
      messageRef: { params: { banner: 'Cisco-1.25', line: '[1m% Invalid input' } },
    });
    expect(host.log.commands).toHaveLength(2);
  });

  it('L24b §5.30: names the policy that stops the bootstrap', async () => {
    const { link } = await open({
      ident: 'OpenSSH_for_Windows_9.5',
      handlers: [
        says(windows, '', {
          stderr: 'Cannot create type. Only core types are supported in this language mode.',
          code: 1,
        }),
      ],
    });
    await expect(detectPlatform(link, realClock)).rejects.toMatchObject({
      code: 'host.windows_policy',
      messageRef: { params: { policy: 'ConstrainedLanguage' } },
    });
  });
});

describe('the probe of a host', () => {
  it.skipIf(process.platform === 'win32')(
    'L24b AC 6: reports the programs of the login shell, their versions and the forwards',
    async () => {
      const at = await programs({
        git: 'echo "git version 2.47.1"',
        tmux: 'exit 0',
        claude: 'echo "2.1.0 (Claude Code)"',
        codex: 'exit 3',
        gh: 'echo "gh version 2.89.0 (2026-01-01)"; echo "https://example.invalid"',
        ...{ bwrap: 'exit 1', 'sandbox-exec': 'exit 1' },
        node: 'sleep 30',
      });
      const { link } = await open({ home: at.home, env: at.env });
      const facts = await probeHost(link, realClock);
      expect(facts).toMatchObject({
        platform: 'posix',
        os: mac ? 'Darwin' : 'Linux',
        arch: expect.stringMatching(/^(x86_64|aarch64|arm64)$/) as string,
        shell: '/bin/sh',
        git: '2.47.1',
        tmux: true,
        watch: 'polling',
        sandbox: {
          mechanism: null,
          relay: mac,
          reasonKey: `guardrails.sandbox.reason.${mac ? 'seatbelt_failed' : 'userns_restricted'}`,
        },
        forwards: { remoteTcp: true, streamLocal: true },
        agentClis: [
          { name: 'claude', version: '2.1.0', path: join(at.bin, 'claude') },
          { name: 'codex', version: null, path: join(at.bin, 'codex') },
        ],
        forgeClis: [{ name: 'gh', version: '2.89.0' }],
        display: { kind: null, permissions: null },
        folders: { home: await realpath(at.home), config: '/srv/config' },
      });
      // It did not answer in five seconds, so its version stays unknown.
      expect(facts.node).toBeUndefined();
      expect(facts.cpus).toBeGreaterThan(0);
      expect(facts.memTotalBytes).toBeGreaterThan(1_000_000);
      // The folder of the socket test is gone again.
      expect(await readdir(join(at.home, 'tmp'))).toEqual([]);
    },
    20_000,
  );

  it.skipIf(process.platform === 'win32')(
    'L24b AC 6: a server without forwarding is a fact of the host, and no failure',
    async () => {
      const at = await programs({ bwrap: 'shift 9; exec "$@"' });
      const { link } = await open({ home: at.home, env: at.env, forwarding: false });
      expect(await probeHost(link, realClock)).toMatchObject({
        forwards: { remoteTcp: false, streamLocal: false },
        sandbox: { mechanism: mac ? 'seatbelt' : 'bwrap', relay: false },
      });
    },
  );
});

it.runIf(hasPowerShell)(
  'L24b §5.30: a Windows host says its memory to a user who is no administrator',
  { timeout: 60_000 },
  async () => {
    const there = await fakeWindows('powershell');
    try {
      expect(await probeHost(there.link, realClock)).toMatchObject({
        platform: 'windows',
        folders: { home: windowsName(there.home) },
        memTotalBytes: 17_174_360_064,
      });
      expect(there.ran.at(-1)).not.toMatch(/Cim|Wmi/);
    } finally {
      await there.close();
    }
  },
);

const read = (platform: 'posix' | 'windows', lines: string[]) =>
  readFacts(platform, [...lines, 'done 1'].map((line) => `koda-probe ${line}`).join('\n'), {
    forwards: { remoteTcp: true, streamLocal: false },
    now: 0,
    bridged: () => true,
  });

describe('what a probe says', () => {
  it('L24b §5.8: takes nothing that the script did not write', () => {
    const facts = read('posix', [
      'os Darwin',
      'arch arm64',
      'home /Users/ada',
      'config relative/folder',
      'cpus many',
      'memBytes 1e9',
      'agent claude 2.1.0 not/a/path',
      'agent other 1 /usr/bin/other',
      'agent grok  /opt/my tools/grok',
      'git ; rm -rf /',
      'sandbox seatbelt',
    ]);
    expect(facts).toMatchObject({
      folders: { home: '/Users/ada' },
      cpus: null,
      memTotalBytes: null,
      agentClis: [{ name: 'grok', version: null, path: '/opt/my tools/grok' }],
      sandbox: { mechanism: 'seatbelt', relay: true },
    });
    expect(facts?.git).toBeUndefined();
    expect(facts?.osVersion).toBeUndefined();
    expect(
      read('posix', ['os Darwin', 'arch arm64', 'home /Users/ada', 'osver 15.1']),
    ).toMatchObject({
      osVersion: '15.1',
    });
    expect(
      readFacts('posix', 'koda-probe os Linux', {
        forwards: { remoteTcp: true, streamLocal: true },
        now: 0,
        bridged: () => true,
      }),
    ).toBeUndefined();
  });

  it('L24b AC 66: the way out of a sandbox takes a forward and a program for the host', () => {
    const of = (streamLocal: boolean, bridged: boolean, sandbox = 'bwrap') =>
      readFacts(
        'posix',
        ['os Linux', 'arch aarch64', 'glibc 2.31', `sandbox ${sandbox}`, 'done 1']
          .map((line) => `koda-probe ${line}`)
          .join('\n'),
        {
          forwards: { remoteTcp: true, streamLocal },
          now: 0,
          bridged: (target) => bridged && target === 'linux-arm64',
        },
      )?.sandbox;
    expect(of(true, true)).toEqual({ mechanism: 'bwrap', relay: true });
    expect(of(false, true)).toEqual({ mechanism: 'bwrap', relay: false });
    expect(of(true, false)).toEqual({ mechanism: 'bwrap', relay: false });
    expect(of(true, true, 'bwrap_missing')).toEqual({
      mechanism: null,
      relay: true,
      reasonKey: 'guardrails.sandbox.reason.bwrap_missing',
    });
  });

  it('L24b §5.30: a Windows host starts with the tier that uploads nothing', () => {
    expect(
      read('windows', [
        'mode FullLanguage',
        'os Windows 10.0.20348.0',
        'arch AMD64',
        'home C:\\Users\\ada',
        'config C:\\Users\\ada\\AppData\\Roaming',
        'data \\\\server\\ada',
        'shell powershell 5.1.20348.1',
        'agent claude 2.1.0 C:\\Users\\ada\\AppData\\Roaming\\npm\\claude.cmd',
        'memBytes 17179869184',
        'cpus 8',
        'detach scheduled-task',
      ]),
    ).toMatchObject({
      folders: { home: 'C:\\Users\\ada', config: 'C:\\Users\\ada\\AppData\\Roaming' },
      cpus: 8,
      memTotalBytes: 17_179_869_184,
      agentClis: [{ name: 'claude', path: 'C:\\Users\\ada\\AppData\\Roaming\\npm\\claude.cmd' }],
      sandbox: { reasonKey: 'guardrails.sandbox.reason.host_unsupported' },
      windows: { driver: 'powershell', detach: 'scheduled-task', durableTerminals: false },
    });
    expect(() => read('windows', ['mode ConstrainedLanguage'])).toThrow(
      expect.objectContaining({ code: 'host.windows_policy' }),
    );
  });
});
