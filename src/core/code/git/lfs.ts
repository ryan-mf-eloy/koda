import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import * as z from 'zod';
import { refused, validate } from './arguments';
import type { Execute } from './process';
import type { Setting } from './registry';

const files = z.array(z.string().min(1)).max(500000);
const branch = z.string().regex(/^refs\/heads\/[^\r\n]+$/);

async function sourceRef(exec: Execute, refspec: string, overrides: string[]) {
  const source = refspec.split(':')[0]!;
  validate(source, 'ref');
  const { stdout } = await exec(
    ['rev-parse', '--symbolic-full-name', '--verify', '--end-of-options', source],
    { overrides },
  );
  return stdout.toString().trim();
}
async function tracked(exec: Execute, ref: string, overrides: string[]) {
  const result = await exec(['ls-tree', '-r', '-z', '--name-only', '--end-of-options', ref], {
    overrides,
  });
  const names = result.stdout.toString().split('\0');
  if (names.pop() !== '' || !files.safeParse(names).success) throw refused();
  const attrs = names.filter((name) => /(^|\/)\.gitattributes$/.test(name));
  if (attrs.length > 512) throw refused();
  for (const name of attrs) {
    const { stdout } = await exec(['cat-file', 'blob', ref + ':' + name], { overrides });
    if (/(?:^|\s)filter=lfs(?:\s|$)/m.test(stdout.toString())) return true;
  }
  return false;
}
async function checkEndpoint(
  exec: Execute,
  settings: Setting[],
  cwd: string,
  url: URL,
  ref: string,
  overrides: string[],
) {
  const config = await lstat(join(cwd, '.lfsconfig')).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw refused();
  });
  if (config) throw refused();
  for (const source of new Set([':', 'HEAD:', ref + ':'])) {
    const { exitCode } = await exec(['cat-file', '-e', source + '.lfsconfig'], {
      exit: [0, 1, 128],
      overrides,
    });
    if (exitCode === 0) throw refused();
  }
  for (const { key, value } of settings) {
    if (/^(?:lfs\.|remote\..+\.lfs|git-lfs\.)/i.test(key)) {
      if (!/^(?:lfs\.(?:push)?url|remote\..+\.lfs(?:push)?url)$/i.test(key)) throw refused();
      const base = url.href.replace(/\/$/, '').replace(/\.git$/, '');
      if (value !== base + '.git/info/lfs' && value !== base + '/info/lfs') throw refused();
    }
  }
}
export async function lfsUpload(
  exec: Execute,
  settings: Setting[],
  cwd: string,
  url: URL,
  remote: string,
  refspec: string,
  overrides: string[],
) {
  const ref = await sourceRef(exec, refspec, overrides);
  if (!(await tracked(exec, ref || refspec.split(':')[0]!, overrides))) return;
  if (!branch.safeParse(ref).success) throw refused();
  await checkEndpoint(exec, settings, cwd, url, ref, overrides);
  await exec(['lfs', 'push', '--', remote, ref], {
    overrides,
    protocol: url.protocol === 'https:' ? 'https' : 'ssh',
  });
}
