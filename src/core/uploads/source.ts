import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { lstat, realpath, type FileHandle } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { BlobIdSchema } from '@koda/contracts/entities/storage';
import { KodaError } from '../kernel';
import type { FileIdentity, UploadFiles, UploadResources } from './resources';
import { FILE_BYTES, type Inspection } from './media-schema';
import { mismatch, officeType } from './sniff';

export interface Opened {
  path: string;
  stat: Stats;
  fh: FileHandle;
}

function identical(left: FileIdentity, right: Stats) {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs
  );
}
function valid(stat: Stats) {
  return stat.isFile() && stat.nlink === 1;
}

export async function checkedFile(
  deps: UploadFiles,
  path: string,
  write = false,
  expected?: FileIdentity,
): Promise<Opened> {
  const { fh, real, stat } = await deps.openFile(path, write).catch(() => {
    throw new KodaError('upload.grant_invalid');
  });
  if (real !== path || !valid(stat) || (expected && !identical(expected, stat))) {
    await fh.close();
    throw new KodaError('upload.grant_invalid');
  }
  return { fh, stat, path };
}

export async function recheck(file: Opened) {
  const { fh, stat, path } = file;
  const current = await fh.stat();
  const named = await lstat(path);
  if (
    !valid(current) ||
    !valid(named) ||
    !identical(stat, current) ||
    !identical(stat, named) ||
    stat.ctimeMs !== current.ctimeMs ||
    (await realpath(path)) !== path
  )
    throw new KodaError('upload.grant_invalid');
}

export async function readRange(fh: FileHandle, start: number, length: number) {
  const bytes = Buffer.alloc(length);
  let at = 0;
  while (at < length) {
    const { bytesRead } = await fh.read(bytes, at, length - at, start + at);
    if (bytesRead === 0) throw new KodaError('blob.not_found');
    at += bytesRead;
  }
  return bytes;
}

async function* chunks(file: Opened) {
  for (let at = 0; at < file.stat.size; at += 262144)
    yield await readRange(file.fh, at, Math.min(file.stat.size - at, 262144));
  await recheck(file);
}

export function sourceStream(file: Opened): Readable {
  return Readable.from(chunks(file), { objectMode: false });
}

export async function readBlob(
  deps: UploadResources,
  id: string,
  limit = FILE_BYTES,
  office?: { mime: string; signal?: AbortSignal | undefined },
): Promise<Buffer> {
  const info = deps.blobs.info(id);
  if (
    !BlobIdSchema.safeParse(id).success ||
    info?.status !== 'ok' ||
    !info.refs ||
    info.sizeBytes > limit
  )
    throw new KodaError('blob.not_found');
  const file = await checkedFile(deps, deps.blobs.pathOf(id));
  try {
    if (file.stat.size !== info.sizeBytes) throw new KodaError('blob.not_found');
    if (office && (await inspectOffice(deps, file, office.signal)) !== office.mime)
      throw new KodaError('blob.forbidden');
    const bytes = await readRange(file.fh, 0, file.stat.size);
    await recheck(file);
    if ('blb_' + createHash('sha256').update(bytes).digest('hex') !== id)
      throw new KodaError('blob.not_found');
    return bytes;
  } finally {
    await file.fh.close();
  }
}

const packages = ['docx', 'pptx', 'xlsx', 'odt', 'ods', 'odp'];
export function isOffice(mime: string) {
  return packages.some((ext) => officeType(ext) === mime);
}

export function officeMime(files: readonly { name: string; bytes: Buffer }[]) {
  const header = (name: string) =>
    files
      .find((entry) => entry.name === name)
      ?.bytes.subarray(0, 65536)
      .toString('utf8') ?? '';
  const odf = header('mimetype').trim();
  if (odf.startsWith('application/vnd.oasis.') && isOffice(odf)) return odf;
  const xml = header('[Content_Types].xml');
  for (const ext of packages.slice(0, 3)) {
    const mime = officeType(ext);
    if (mime && xml.includes(mime + '.') && xml.includes('.main+xml')) return mime;
  }
  return undefined;
}

async function inspectOffice(deps: UploadResources, file: Opened, signal?: AbortSignal) {
  const files = await deps
    .readZip(
      file.path,
      { maxFiles: 2000, maxFileBytes: FILE_BYTES, maxTotalBytes: FILE_BYTES },
      signal,
    )
    .catch(() => {
      if (signal?.aborted) throw new KodaError('rpc.cancelled');
      return [];
    });
  return officeMime(files);
}

export async function inspectFile(
  deps: UploadResources,
  file: Opened,
  name: string,
): Promise<Inspection> {
  const bytes = await readRange(file.fh, 0, Math.min(8193, file.stat.size));
  const probe = await deps.media.probe(bytes, name);
  if (probe.mime === 'application/zip') {
    const mime = await inspectOffice(deps, file);
    if (mime) return { mime, flags: mismatch(name, mime) ? { extension_mismatch: true } : {} };
  }
  if (!/^(?:image\/|audio\/|video\/webm|application\/pdf)/.test(probe.mime)) return probe;
  const full =
    file.stat.size === bytes.length ? bytes : await readRange(file.fh, 0, file.stat.size);
  return deps.media.inspect(full, name);
}
