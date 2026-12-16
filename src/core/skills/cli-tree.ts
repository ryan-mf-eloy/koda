import { lstatSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import type { ArchiveFile } from '../storage';
import { KodaError } from '../kernel';
import { child, exact, unsafe } from './disk';
import { hash, readVerified } from './files';
import { renderSkill } from './format';
import { editRoot, owned } from './cli-root';
import type { Context, Row } from './records';
import type { Checkout } from './cli-store';

function digest(items: { name: string; id: string; executable: boolean }[]) {
  return hash(
    JSON.stringify(items.sort((a, b) => (a.name < b.name ? -1 : a.name === b.name ? 0 : 1))),
  );
}

export function expected(row: Row) {
  return digest([
    { name: 'SKILL.md', id: 'blb_' + hash(renderSkill(row, true)), executable: false },
    ...(row.trusted
      ? row.files.map((file) => ({
          name: file.path,
          id: file.blobId,
          executable: process.platform !== 'win32' && file.executable,
        }))
      : []),
  ]);
}
export function actual(files: ArchiveFile[]) {
  return digest(
    files.map((file) => ({
      name: file.name,
      id: 'blb_' + hash(file.bytes),
      executable: process.platform !== 'win32' && !!(file.mode & 0o111),
    })),
  );
}

export async function tree(ctx: Context, dir: string) {
  exact(dir);
  const files = await ctx.archives.readValidatedFolder(dir, ctx.archives.SKILL_ARCHIVE_LIMITS);
  exact(dir);
  return { files, digest: actual(files) };
}

export async function inspect(ctx: Context, prior: Checkout) {
  owned(ctx, prior.root, prior.dir);
  if (!lstatSync(prior.dir, { throwIfNoEntry: false })) return undefined;
  try {
    return (await tree(ctx, prior.dir)).digest;
  } catch {
    // Preserve a tree even when malformed paths or a link make it ineligible for import.
    return hash('unreadable');
  }
}

async function write(dir: string, file: ArchiveFile) {
  const parts = file.name.split('/');
  const leaf = parts.pop();
  if (!leaf) unsafe();
  const folder = parts.reduce(child, dir);
  const path = join(folder, leaf);
  const out = await open(path, 'wx', file.mode & 0o111 ? 0o700 : 0o600);
  try {
    exact(folder);
    await out.writeFile(file.bytes);
  } finally {
    await out.close();
  }
}

export async function stage(ctx: Context, root: string, row: Row) {
  const parent = editRoot(ctx, root);
  const dir = mkdtempSync(join(parent, '.pending-'));
  try {
    await write(dir, { name: 'SKILL.md', mode: 0o600, bytes: renderSkill(row, true) });
    if (row.trusted)
      for (const file of row.files) {
        const bytes = await readVerified(ctx.blobs, file);
        await write(dir, { name: file.path, bytes, mode: file.executable ? 0o700 : 0o600 });
      }
    return dir;
  } catch (error) {
    discard(dir);
    throw error;
  }
}

export function discard(dir: string) {
  exact(dir);
  rmSync(dir, { recursive: true, force: true });
}

export function publish(ctx: Context, prepared: string, item: Checkout) {
  owned(ctx, item.root, item.dir);
  exact(prepared);
  if (lstatSync(item.dir, { throwIfNoEntry: false })) throw new KodaError('db.conflict');
  renameSync(prepared, item.dir);
}
