import { createHash } from 'node:crypto';
import { CHUNK_BYTES } from '@koda/contracts/entities/uploads';
import { KodaError } from '../kernel';
import type { Intake } from './intake';
import type { BridgeFile, BridgeNotice } from './bridge-ports';

export const bridgeCaller = { principal: 'system', clientId: 'bridge' } as const;

export function validateName(name: string) {
  const leaf = name
    .split(/[\\/]/)
    .at(-1)
    ?.replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 512);
  if (!leaf) throw new KodaError('upload.not_found');
  return leaf;
}

export function reason(error: unknown): BridgeNotice['key'] {
  if (!(error instanceof KodaError)) return 'upload.not_found';
  switch (error.code) {
    case 'upload.image_too_large':
    case 'upload.too_large':
      return error.code;
    case 'storage.quota_exceeded':
    case 'storage.disk_full':
    case 'upload.quota':
      return 'upload.quota';
    case 'rpc.cancelled':
      throw error;
    default:
      return 'upload.not_found';
  }
}

export async function downloadFile(
  intake: Intake,
  file: BridgeFile,
  name: string,
  signal?: AbortSignal,
) {
  const { uploads } = intake;
  const {
    value: { uploadId },
  } = await uploads.begin({ name, size: file.size }, bridgeCaller);
  try {
    const sha = createHash('sha256');
    let received = 0;
    const stream = await file.download(file.size, signal);
    for await (const raw of stream) {
      if (signal?.aborted) throw new KodaError('rpc.cancelled');
      const bytes = typeof raw === 'string' ? Buffer.from(raw) : (raw as unknown);
      if (!(bytes instanceof Uint8Array)) throw new KodaError('upload.not_found');
      if (bytes.byteLength > file.size - received) throw new KodaError('upload.too_large');
      sha.update(bytes);
      for (let at = 0; at < bytes.byteLength; at += CHUNK_BYTES) {
        const part = Buffer.from(bytes.subarray(at, at + CHUNK_BYTES));
        await uploads.append(
          { uploadId, offset: received, bytes: part.toString('base64') },
          bridgeCaller,
        );
        received += part.byteLength;
      }
    }
    if (signal?.aborted) throw new KodaError('rpc.cancelled');
    if (received !== file.size) throw new KodaError('upload.hash_mismatch');
    return (await uploads.commit({ uploadId, sha256: sha.digest('hex') }, bridgeCaller)).value;
  } catch (error) {
    await uploads.cancel({ uploadId }, bridgeCaller);
    throw error;
  }
}
