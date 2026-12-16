import { createHash } from 'node:crypto';
import { constants, lstatSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { KodaError } from '../kernel';
import type { ArchiveFile, ArchiveEntry, ArchiveLimits } from '../storage';
import { invalid } from './package-format';
import type { TransferContext } from './transfer-ports';

export interface StreamFile {
  name: string;
  size: number;
  blobId: string;
  open(): Readable;
}

export type PackageFile = ArchiveFile | StreamFile;
export interface CheckedFile {
  name: string;
  size: number;
  mode: number;
  blobId: string;
}

function unsafe(): never {
  throw new KodaError('import.unsafe_path');
}
export function validateFiles(
  t: TransferContext,
  files: readonly PackageFile[],
  limits: ArchiveLimits,
) {
  const seen = new Set<string>(),
    entries: ArchiveEntry[] = [];
  for (const file of files) {
    if (file.name.length > 1024) unsafe();
    const size = 'bytes' in file ? file.bytes.length : file.size;
    entries.push({ name: file.name, size, type: 'file' });
    const names = file.name.split('/');
    for (let i = 1; i < names.length; i++) seen.add(names.slice(0, i).join('/'));
  }
  for (const name of seen) entries.push({ name, type: 'directory', size: 0 });
  t.archives.validateArchiveEntries(entries, limits);
}

function newTree(t: TransferContext, dir: string) {
  const { exact, child } = t.skillDirectories;
  exact(dirname(dir));
  mkdirSync(dir, { mode: 0o700 });
  const stamp = lstatSync(dir);
  function check() {
    exact(dir);
    const root = lstatSync(dir);
    if (stamp.ino !== root.ino || stamp.dev !== root.dev) unsafe();
  }
  async function write(file: PackageFile, exporting: boolean): Promise<CheckedFile> {
    check();
    const parts = file.name.split('/'),
      leaf = parts.pop();
    if (!leaf || leaf === '.' || leaf === '..') unsafe();
    const parent = parts.reduce(child, dir);
    const path = join(parent, leaf);
    const mode = 'mode' in file ? file.mode : 0o100644;
    const handle = await open(path, 'wx', exporting && mode & 0o111 ? 0o700 : 0o600);
    try {
      const info = await handle.stat();
      exact(parent);
      const disk = lstatSync(path);
      if (info.nlink !== 1 || info.ino !== disk.ino || info.dev !== disk.dev) unsafe();
      const blobId = await putBytes(handle, file);
      check();
      return { name: file.name, mode, blobId, size: (await handle.stat()).size };
    } finally {
      await handle.close();
    }
  }
  async function verify(files: readonly CheckedFile[]) {
    check();
    for (const file of files) await verifyFile(t, join(dir, file.name), file);
    check();
  }
  function remove() {
    try {
      check();
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // A replaced directory cannot be safely removed by path. The next boot sweeps tmp.
      t.agents.logger.warn('Agent package cleanup could not verify its directory.');
    }
  }
  return { dir, check, write, verify, remove };
}
export type PackageTree = ReturnType<typeof newTree>;

async function putBytes(handle: Awaited<ReturnType<typeof open>>, file: PackageFile) {
  const hash = createHash('sha256');
  if ('bytes' in file) {
    hash.update(file.bytes);
    await handle.writeFile(file.bytes);
  } else {
    let seen = 0;
    for await (const chunk of file.open()) {
      if (!Buffer.isBuffer(chunk) || (seen += chunk.length) > file.size) invalid();
      hash.update(chunk);
      await handle.writeFile(chunk);
    }
    if (seen !== file.size) invalid();
  }
  const id = 'blb_' + hash.digest('hex');
  if ('blobId' in file && id !== file.blobId) invalid();
  return id;
}

async function verifyFile(t: TransferContext, path: string, file: CheckedFile) {
  const { exact } = t.skillDirectories;
  exact(dirname(path));
  const before = lstatSync(path);
  if (!before.isFile() || before.nlink !== 1 || before.size !== file.size) unsafe();
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const check = async () => {
      exact(dirname(path));
      for (const now of [await handle.stat(), lstatSync(path)]) {
        if (now.ino !== before.ino || now.dev !== before.dev || now.ctimeMs !== before.ctimeMs)
          unsafe();
      }
    };
    await check();
    const hash = createHash('sha256');
    for await (const chunk of handle.createReadStream({ autoClose: false }))
      hash.update(chunk as Buffer);
    await check();
    if ('blb_' + hash.digest('hex') !== file.blobId) invalid();
  } finally {
    await handle.close();
  }
}

export function importTree(t: TransferContext, id: string) {
  const { child } = t.skillDirectories;
  const root = child(child(realpathSync.native(t.dataDir), 'tmp'), 'imports');
  return newTree(t, join(root, id));
}

export function exportTree(t: TransferContext, path: string) {
  if (!isAbsolute(path)) unsafe();
  const dir = join(realpathSync.native(dirname(path)), basename(path));
  const inner = relative(realpathSync.native(t.dataDir), dir);
  if (!isAbsolute(inner) && inner !== '..' && !inner.startsWith('..' + sep)) unsafe();
  return newTree(t, dir);
}
