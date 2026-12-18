import { createHash } from 'node:crypto';
import { join } from 'node:path';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import type { GitInvocation } from '../ports';
import type { ProjectsDeps } from './ports';

export const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function commands(
  d: ProjectsDeps,
  cwd: string,
  signal = new AbortController().signal,
  indexFile?: string,
) {
  return async (
    argv: GitInvocation['argv'],
    options: Omit<GitInvocation, 'argv' | 'cwd' | 'signal'> = {},
  ) => {
    signal.throwIfAborted();
    const result = await d.git.run({
      argv,
      cwd,
      signal,
      ...(indexFile ? { indexFile } : {}),
      ...options,
    });
    signal.throwIfAborted();
    const data = z.string().parse(new TextDecoder('utf-8', { fatal: true }).decode(result.stdout));
    return { ...result, data, text: data.trimEnd() };
  };
}
export function paths(input: readonly string[]) {
  return { stdin: Buffer.from(input.join('\0') + '\0') };
}
export async function readPair<A, B>(first: Promise<A>, second: Promise<B>) {
  const reads = [first, second] as const;
  try {
    return await Promise.all(reads);
  } catch (error) {
    // Keep the refresh lock until the sibling has also stopped, including on cancellation.
    await Promise.allSettled(reads);
    throw error;
  }
}
export function checked(d: ProjectsDeps, root: string, path: string) {
  d.git.validate(path, 'path');
  if (
    path.includes('\\') ||
    path.includes(':') ||
    path.split('/').some((c) => !c || c === '.' || c === '..' || /^\.git[. ]*$/i.test(c))
  )
    throw new KodaError('code.path_denied');
  const file = join(root, path);
  if (!d.allowed(file)) throw new KodaError('code.path_denied');
  return file;
}
export async function contained(d: ProjectsDeps, root: string, path: string) {
  const file = checked(d, root, path);
  if ((await d.workspace.realpath(file)) !== file) throw new KodaError('code.path_denied');
  return file;
}
export function exclusive() {
  const pending = new Map<string, Promise<void>>();
  return {
    busy: (id: string) => pending.has(id),
    async run<T>(id: string, task: () => Promise<T>) {
      const previous = pending.get(id);
      let resolve: () => void = () => {};
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      pending.set(id, promise);
      try {
        await previous;
        return await task();
      } finally {
        resolve();
        if (pending.get(id) === promise) pending.delete(id);
      }
    },
  };
}
