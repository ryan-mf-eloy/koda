import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { officeMime } from '../uploads';
import { readValidatedZip, validateArchiveEntries, AGENT_ARCHIVE_LIMITS } from '../storage';
import type { IngestWorker } from './worker';

async function zip(bytes: Uint8Array, signal: AbortSignal) {
  const dir = await mkdtemp(join(tmpdir(), 'koda-ingest-'));
  try {
    const file = join(dir, 'archive');
    await writeFile(file, bytes, { mode: 0o600, flag: 'wx', signal });
    return await readValidatedZip(file, AGENT_ARCHIVE_LIMITS, signal);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}
export async function unpack(
  worker: IngestWorker,
  bytes: Uint8Array,
  mime: string,
  signal: AbortSignal,
) {
  if (mime === 'application/zip') {
    const files = await zip(bytes, signal);
    return { files, office: officeMime(files) };
  }
  const files = await worker.tar(bytes, signal);
  validateArchiveEntries(
    files.map((f) => ({ name: f.name, type: 'file', size: f.bytes.length })),
    AGENT_ARCHIVE_LIMITS,
  );
  return { files, office: undefined };
}
