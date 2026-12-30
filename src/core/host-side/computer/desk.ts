import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Duplex, type Readable, type Writable } from 'node:stream';
import { KodaError } from '../../kernel';
import type { UserScreen } from './display';

const NAME = 'koda-desk';
const DIGEST = /^[a-f0-9]{64}$/;

/** A child of this Core, as `core/processes` starts it. */
export interface DeskChild {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  readonly exited: Promise<unknown>;
  stop(): Promise<unknown>;
}

/**
 * The newest `koda-desk` that the desktop placed (L24b §2.6). Its folder has the name of its
 * SHA-256, and a file with other bytes is none.
 */
export async function findDesk(bin: string, uid: number): Promise<string | undefined> {
  const found: { file: string; digest: string; at: number }[] = [];
  for (const digest of await readdir(bin).catch(() => [])) {
    if (!DIGEST.test(digest)) continue;
    const file = join(bin, digest, NAME);
    const stat = await lstat(file).catch(() => undefined);
    if (stat?.isFile() && stat.uid === uid) found.push({ file, digest, at: stat.mtimeMs });
  }
  for (const { file, digest } of found.sort((a, b) => b.at - a.at)) {
    const bytes = await readFile(file).catch(() => undefined);
    if (bytes && createHash('sha256').update(bytes).digest('hex') === digest) return file;
  }
  return undefined;
}

/**
 * Starts `koda-desk` in the session of the user of this host (L23 §5.11). It is a child with pipes,
 * so nobody else can speak to it and it lets go of every key when this Core ends (R5057).
 */
export function createHostDesk(deps: {
  /** `~/.koda/bin` */
  bin: string;
  home: string;
  uid: number;
  screen(): UserScreen | null;
  spawn(command: string, env: Record<string, string>): Promise<DeskChild>;
}): () => Promise<Duplex> {
  return async () => {
    const screen = deps.screen();
    const display = screen?.kind === 'x11' ? screen.display : null;
    const program = display === null ? undefined : await findDesk(deps.bin, deps.uid);
    if (display === null || program === undefined) throw new KodaError('computer.unsupported');
    const child = await deps.spawn(program, {
      ...{ HOME: deps.home, DISPLAY: display },
      ...(screen?.xAuthority ? { XAUTHORITY: screen.xAuthority } : {}),
    });
    const { stdin, stdout, stderr } = child;
    if (!stdin || !stdout) {
      await child.stop();
      throw new KodaError('computer.driver_failed');
    }
    stderr?.on('error', () => undefined).resume();
    const pipe = Duplex.from({ writable: stdin, readable: stdout });
    pipe.once('close', () => void child.stop().catch(() => undefined));
    const over = () => void pipe.destroy();
    child.exited.then(over, over);
    return pipe;
  };
}
