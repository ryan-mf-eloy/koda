/**
 * `spawn` of node-pty through the program `script` of the host (R5285, L24b §5.29), for the
 * `portable` bundle. `script` opens the terminal and copies it to and from its own streams. A small
 * shell inside the terminal tells who it is, sets the size and keeps the exit code, because not
 * every `script` passes that on.
 */
import { spawn as start, spawnSync, type ChildProcessByStdio } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';

interface Options {
  cwd?: string;
  env?: Record<string, string | undefined>;
  cols?: number;
  rows?: number;
  name?: string;
}
interface Exit {
  exitCode: number;
  signal?: number;
}
type Listener<T> = (value: T) => void;

/** `$1` is the folder for the answers, `$2` the size, `$3` the shell of the user. */
const INSIDE = [
  'd=$1; stty rows "${2%x*}" cols "${2#*x}"',
  'if [ -n "$3" ]; then SHELL=$3; export SHELL; else unset SHELL; fi',
  'shift 3',
  // `echo` ends the line: the `tty` of Ubuntu 26.04 writes no line end into a file (R5558).
  '{ echo "$$"; echo "$(tty)"; } > "$d/part" && mv "$d/part" "$d/ready"',
  '"$@"',
  'echo "$?" > "$d/exit"',
].join('\n');
const MOST_WAIT_MS = 5_000;

const quote = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`;

/** util-linux and BusyBox take one line for a shell, the systems from BSD take words. */
let oneLine: boolean | undefined;
function argumentsOf(words: readonly string[]): string[] {
  if (oneLine === undefined) {
    const { stdout, stderr } = spawnSync('script', ['--version'], { encoding: 'utf8', input: '' });
    oneLine = /util-linux|busybox/i.test(`${stdout} ${stderr}`);
  }
  return oneLine
    ? ['-q', '-f', '-c', words.map(quote).join(' '), '/dev/null']
    : ['-q', '/dev/null', ...words];
}

/** The callers want the id of the process at once, as from node-pty. */
function waitFor(file: string, alive: () => boolean): string | undefined {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (let waited = 0; waited < MOST_WAIT_MS && alive(); waited += 5) {
    if (existsSync(file)) return readFileSync(file, 'utf8');
    Atomics.wait(pause, 0, 0, 5);
  }
  return undefined;
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function spawn(command: string, args: string[] | string, options: Options = {}) {
  const { cwd, env = process.env, cols = 80, rows = 24, name = 'xterm' } = options;
  const folder = mkdtempSync(join(tmpdir(), 'koda-pty-'));
  const given = typeof args === 'string' ? args.split(' ') : args;
  const words = ['/bin/sh', '-c', INSIDE, 'sh', folder, `${rows}x${cols}`, env['SHELL'] ?? ''];
  const errors = openSync(join(folder, 'errors'), 'w');
  // Node gives a program a socket for its input, and the `script` of macOS ends on one ("Operation
  // not supported on socket"). So it reads a pipe that a `cat` of its own fills (R5415).
  const pipe = join(folder, 'in');
  spawnSync('mkfifo', [pipe], { stdio: ['ignore', 'ignore', errors] });
  const outside = argumentsOf([...words, command, ...given]);
  // `script` starts the shell that `SHELL` names, so inside it goes back to what it was.
  const child = start('/bin/sh', ['-c', 'exec script "$@" < "$0"', pipe, ...outside], {
    ...(cwd === undefined ? {} : { cwd }),
    env: { ...env, TERM: name, SHELL: '/bin/sh' },
    stdio: ['ignore', 'pipe', errors],
  }) as ChildProcessByStdio<null, Readable, null>;
  const input = start('/bin/sh', ['-c', 'exec cat > "$0"', pipe], {
    stdio: ['pipe', 'ignore', errors],
  }) as ChildProcessByStdio<Writable, null, null>;
  closeSync(errors);
  const onData = new Set<Listener<string>>();
  const onExit = new Set<Listener<Exit>>();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (text: string) => onData.forEach((listener) => listener(text)));
  // A write that comes after the end is lost, as it is in a real terminal.
  input.stdin.on('error', () => undefined);
  input.on('error', () => undefined);
  const { pid: outer } = child;
  const ready = outer === undefined ? undefined : waitFor(join(folder, 'ready'), () => runs(outer));
  const [, pid, terminal] = /^(\d+)\n(\/dev\/[\w/]+)\n$/.exec(ready ?? '') ?? [];
  if (pid === undefined || terminal === undefined) {
    child.on('error', () => undefined);
    child.kill('SIGKILL');
    input.kill('SIGKILL');
    const why =
      `${readFileSync(join(folder, 'errors'), 'utf8').slice(0, 500)}${ready ?? ''}`.trim();
    rmSync(folder, { recursive: true, force: true });
    throw new Error(`This host has no \`script\` that can open a terminal. ${why}`);
  }
  const leader = Number(pid);
  child.on('close', () => {
    input.kill('SIGKILL');
    const file = join(folder, 'exit');
    const code = existsSync(file) ? Number(readFileSync(file, 'utf8')) : undefined;
    rmSync(folder, { recursive: true, force: true });
    onExit.forEach((listener) =>
      listener(code === undefined ? { exitCode: 0, signal: 9 } : { exitCode: code }),
    );
  });
  const listen =
    <T>(listeners: Set<Listener<T>>) =>
    (listener: Listener<T>) => {
      listeners.add(listener);
      return { dispose: () => void listeners.delete(listener) };
    };
  return {
    pid: leader,
    onData: listen(onData),
    onExit: listen(onExit),
    write: (text: string) => void input.stdin.write(text),
    resize: (width: number, height: number) =>
      void spawnSync('/bin/sh', ['-c', `stty rows ${height} cols ${width} < "$0"`, terminal]),
    pause: () => void child.stdout.pause(),
    resume: () => void child.stdout.resume(),
    kill: (signal: NodeJS.Signals = 'SIGHUP') => {
      if (runs(leader)) process.kill(leader, signal);
    },
  };
}
