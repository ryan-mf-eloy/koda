import type { Readable } from 'node:stream';
import type { Clock } from '../../kernel';
import { KodaError } from '../../kernel';
import type { ExecOptions, HostChannel } from '../ports';

/** The fixed text of an SSH request on a POSIX host. Everything else goes to its input (§5.5). */
export const POSIX_COMMAND = '/bin/sh -s';

export interface ScriptResult {
  /** Null when a signal ended it, or when the host did not say. */
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface ScriptOptions {
  timeoutMs: number;
  signal?: AbortSignal | undefined;
  class?: ExecOptions['class'];
  passing?: boolean;
  /** For an answer that grows with the host. */
  maxBytes?: number;
}
export type Exec = (command: string, options: ExecOptions) => Promise<HostChannel>;

/** What comes back of each output. The rest is read and dropped, so the command can end. */
export const OUTPUT_LIMIT = 64 * 1024;

function collect(from: Readable, limit = OUTPUT_LIMIT): () => string {
  const chunks: Buffer[] = [];
  let size = 0;
  from.on('data', (chunk: Buffer) => {
    if (size >= limit) return;
    chunks.push(chunk.subarray(0, limit - size));
    size += chunk.length;
  });
  return () => Buffer.concat(chunks).toString('utf8');
}

/**
 * Runs one script with a fixed command. It resolves for every exit code. `host.unreachable` when it
 * takes too long, `host.offline` when the connection ends first.
 */
export async function runScript(
  exec: Exec,
  command: string,
  input: string,
  options: ScriptOptions,
  clock: Clock,
): Promise<ScriptResult> {
  const { signal } = options;
  const channel = await exec(command, {
    class: options.class ?? 'short',
    ...(options.passing ? { passing: true } : {}),
    ...(signal ? { signal } : {}),
  });
  const stdout = collect(channel.stdout, options.maxBytes);
  const stderr = collect(channel.stderr);
  return new Promise((resolve, reject) => {
    const settle = (work: () => void) => {
      cancel();
      signal?.removeEventListener('abort', stop);
      work();
    };
    const stop = () =>
      settle(() => {
        channel.close();
        reject(new KodaError('rpc.cancelled'));
      });
    const cancel = clock.setTimer(options.timeoutMs, () =>
      settle(() => {
        channel.close();
        reject(new KodaError('host.unreachable', { detail: 'no answer to a script' }));
      }),
    );
    signal?.addEventListener('abort', stop, { once: true });
    // It may have come while the channel was opened.
    if (signal?.aborted) return stop();
    channel.exited.then(
      ({ code }) => settle(() => resolve({ code, stdout: stdout(), stderr: stderr() })),
      (error: unknown) =>
        settle(() => reject(error instanceof Error ? error : new KodaError('host.offline'))),
    );
    channel.stdin.on('error', () => undefined);
    channel.stdin.end(input);
  });
}
