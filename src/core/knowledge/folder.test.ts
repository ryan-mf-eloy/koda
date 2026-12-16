import { it, expect } from 'vitest';
import { join } from 'node:path';
import { writeFile, mkdir, symlink } from 'node:fs/promises';
import { tempDir } from '../kernel/testing';
import { walk } from './folder';
it('L13 AC 14, L13 AC 27: recheck the denylist and skip links, hidden paths, git and Koda exclusions', async ({
  onTestFinished,
}) => {
  const t = tempDir();
  onTestFinished(() => t.cleanup());
  const root = join(t.path, 'root');
  await mkdir(root);
  for (const path of ['.git', 'secret', 'hidden', 'node_modules', 'unlisted', 'ok']) {
    await mkdir(join(root, path));
    await writeFile(join(root, path, 'notes.md'), 'fixture');
  }
  await writeFile(join(root, 'omit.log'), 'ignored');
  await writeFile(join(root, '.kodaignore'), 'secret/\n*.log');
  await writeFile(join(root, '.gitignore'), 'hidden/');
  await symlink(t.path, join(root, 'escape'), 'junction');
  const list = async () => {
    const found = [];
    for await (const file of walk(
      root,
      [],
      (p) => !p.endsWith('unlisted'),
      new AbortController().signal,
    ))
      found.push(file.externalId);
    return found;
  };
  expect(await list()).toEqual(['ok/notes.md']);
});
