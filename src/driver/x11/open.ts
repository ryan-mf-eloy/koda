import type { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { cookieFor, displayAddress } from './authority';
import { openDisplay } from './connection';
import { createTypist, type Typist } from './typist';

/** The typist of the display this process was started for. */
export async function openTypist(
  env: NodeJS.ProcessEnv,
  wait: (ms: number) => Promise<void>,
): Promise<Typist> {
  const address = displayAddress(env['DISPLAY'] ?? '');
  if (!address) throw new Error('display');
  const file = env['XAUTHORITY'] ?? join(homedir(), '.Xauthority');
  const authority: Buffer | null = await readFile(file).catch(() => null);
  const cookie = authority && cookieFor(authority, address.number, hostname());
  return createTypist(await openDisplay(address, cookie), { wait });
}
