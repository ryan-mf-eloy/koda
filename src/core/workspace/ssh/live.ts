import { PassThrough, type Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { KodaError, terminalScreen } from '../../kernel';
import { processGraceMs } from '../local/process';
import type { ProcessHandle, SpawnOpts } from '../ports';
import { superviseRuntime } from '../streaming/pipe';
import { commandOf, record, type Exit, type HostProcessEnv } from './process-env';

/**
 * Programs that live as long as their connection (L24b §5.6): the pipes of a server or an agent
 * CLI, and a terminal. A supervisor on the host ends them when this computer is gone.
 */

const TOUCH_MS = 5_000;

/** Both outputs in the order in which they arrive. */
export function merged(streams: readonly Readable[]): Readable {
  const both = new PassThrough();
  let open = streams.length;
  for (const stream of streams) {
    stream.pipe(both, { end: false });
    stream.once('close', () => {
      if ((open -= 1) === 0) both.end();
    });
  }
  return both;
}

/** What a program says beside its answers. The first line belongs to the supervisor. */
function diagnostics(stderr: Readable, give: (chunk: Uint8Array) => void) {
  let after = false;
  stderr.on('data', (chunk: Buffer) => {
    const start = after ? 0 : chunk.indexOf(10) + 1;
    if (after || start > 0) {
      after = true;
      if (start < chunk.length) give(chunk.subarray(start));
    }
  });
}

/** Ends a program when its caller says so or its time is over, and after a grace for certain. */
export function ending(
  env: HostProcessEnv,
  opts: SpawnOpts,
  kill: (name: 'SIGTERM' | 'SIGKILL') => void,
) {
  const cancels: (() => void)[] = [];
  let asked = false;
  const terminate = () => {
    if (asked) return;
    asked = true;
    kill('SIGTERM');
    cancels.push(env.clock.setTimer(processGraceMs(opts.owner), () => kill('SIGKILL')));
  };
  if (opts.timeoutMs > 0) cancels.push(env.clock.setTimer(opts.timeoutMs, terminate));
  if (opts.signal.aborted) terminate();
  else opts.signal.addEventListener('abort', terminate, { once: true });
  return () => {
    for (const cancel of cancels) cancel();
    opts.signal.removeEventListener('abort', terminate);
  };
}

export async function spawnPipes(
  env: HostProcessEnv,
  argv: readonly string[],
  opts: SpawnOpts,
): Promise<ProcessHandle> {
  const id = env.rows.newId();
  const command = await commandOf(env, argv, opts);
  const driver = await env.driver(opts.signal);
  const channel = await driver.pipes(id, command, opts.signal);
  const rest = new PassThrough();
  if (!opts.stdoutOnly) {
    diagnostics(channel.stderr, (chunk) => rest.write(chunk));
    channel.stderr.once('close', () => rest.end());
  } else if (opts.onStderr) diagnostics(channel.stderr, opts.onStderr);
  let lost = false;
  const proc = await superviseRuntime(
    {
      ...channel,
      // A program that was killed has a code and a signal, or the code alone.
      exited: channel.exited.then(
        ({ code, signal }) => ({ exitCode: signal ? null : code, signal }),
        (error: unknown) => {
          lost = error instanceof KodaError && error.code === 'host.offline';
          throw error;
        },
      ),
    },
    env.clock,
    opts.signal,
  );
  const row = record(env, id, argv, opts, { pgid: proc.pid, startTime: proc.procStartTime });
  if (opts.stdin instanceof Uint8Array) proc.write(opts.stdin);
  if (opts.stdin !== 'pipe') proc.endInput();
  const output = opts.stdoutOnly ? proc.output : merged([channel.stdout, rest]);
  const release = ending(env, opts, (name) => proc.kill(name));
  const exited = proc.exited
    .then(
      (exit) => {
        row.ended(exit.exitCode);
        return exit;
      },
      (error: unknown) => {
        // The supervisor ends the program by itself. Only the next connection can tell that it did.
        row.left();
        throw lost ? new KodaError('host.offline') : error;
      },
    )
    .finally(release);
  exited.catch(() => undefined);
  return { ...proc, output, exited, egress: null };
}

export async function spawnTerminal(
  env: HostProcessEnv,
  argv: readonly string[],
  opts: SpawnOpts & { pty: NonNullable<SpawnOpts['pty']> },
): Promise<ProcessHandle> {
  const id = env.rows.newId();
  const command = await commandOf(env, argv, opts);
  const driver = await env.driver(opts.signal);
  const { cols, rows, term, scrollback = 10_000 } = opts.pty;
  const terminal = await driver.terminal(id, command, { cols, rows, term }, opts.signal);
  const { identity, stdout } = terminal;
  const row = record(env, id, argv, opts, identity);

  const chunks: Buffer[] = [];
  let wake: () => void = () => undefined;
  let over = false;
  let disposed = false;
  let killed = false;
  const screen = terminalScreen(env.clock, {
    cols,
    rows,
    scrollback,
    pause: () => stdout.pause(),
    resume: () => stdout.resume(),
    running: () => !over,
    emit(data) {
      chunks.push(Buffer.from(data));
      wake();
    },
  });
  const decoder = new StringDecoder('utf8');
  stdout.on('data', (chunk: Buffer) => screen.push(decoder.write(chunk)));
  terminal.stderr.resume();

  async function* output(): AsyncIterable<Uint8Array> {
    for (;;) {
      const chunk = chunks.shift();
      if (chunk) {
        yield chunk;
        screen.ack(chunk.length);
      } else if (over) return;
      else await new Promise<void>((resolve) => (wake = resolve));
    }
  }

  const kill = () => {
    if (over || killed) return;
    killed = true;
    // Its end takes the whole session along. The group is asked too: a hangup can be ignored.
    screen.hold(false);
    terminal.close();
    driver.stop(identity, processGraceMs(opts.owner)).catch(() => undefined);
  };
  let cancelTouch: () => void = () => undefined;
  const touch = () => {
    void terminal.touch().catch(() => undefined);
    cancelTouch = env.clock.setTimer(TOUCH_MS, touch);
  };
  touch();
  const release = ending(env, opts, kill);

  /** The last words go to the reader before the end does. */
  const drained = () =>
    new Promise<void>((resolve) => {
      const finish = () => {
        over = true;
        wake();
        resolve();
      };
      if (disposed) return finish();
      screen.push(decoder.end());
      screen.settled(finish);
    });
  async function settle(): Promise<Exit> {
    try {
      const { code, signal } = await terminal.exited;
      row.ended(signal ? null : code);
      return { exitCode: signal ? null : code, signal };
    } catch (error) {
      row.left();
      if (!killed) throw error;
      return { exitCode: null, signal: null };
    } finally {
      release();
      cancelTouch();
      await drained();
    }
  }
  const exited = settle().then((exit) => (killed ? { exitCode: null, signal: 'SIGKILL' } : exit));
  exited.catch(() => undefined);
  return {
    pid: identity.pgid,
    pgid: identity.pgid,
    output: output(),
    write(data) {
      if (over) throw new KodaError('terminal.exited');
      terminal.stdin.write(data);
    },
    endInput() {
      if (!over) terminal.stdin.write('\x04');
    },
    kill,
    exited,
    egress: null,
    pty: {
      pause: () => screen.hold(true),
      resume: () => screen.hold(false),
      resize(size) {
        if (over) return;
        screen.flush();
        terminal.resize(size.cols, size.rows);
        screen.resize(size.cols, size.rows);
      },
      snapshot: (lines) =>
        new Promise((resolve, reject) => {
          if (disposed) reject(new KodaError('terminal.exited'));
          else screen.snapshot(lines, resolve);
        }),
      dispose() {
        if (disposed) return;
        disposed = true;
        kill();
        screen.dispose();
        over = true;
        wake();
      },
    },
  };
}
