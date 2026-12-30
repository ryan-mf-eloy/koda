import { LinkFileSchema, MESSAGE_FILES, type LinkFile } from '@koda/contracts/link/shared';
import type { Principal } from '@koda/contracts/principal';
import type { WriteTx } from '../db';
import { KodaError } from '../kernel';
import { MESSAGE_BYTES } from './media-schema';
import type { HeldUpload, MirroredFiles, UploadClaims } from './ports';
import { decodeFlags, receipt } from './receipts';
import type { UploadResources } from './resources';
import { imageQuery } from './image-query';

/**
 * The files of a message that lives on a host (L24b §4.5). On its way there a file belongs to the
 * run that carries it. A message that comes back names its files by their digests: bytes that are
 * here get the message as an owner at once, and the others wait in `mirror_blobs` until somebody
 * looks at them. A row of `blobs` is never written from what a host says (AC 72).
 */

const attachment = (messageId: string, ord: number) => ({
  kind: 'attachment' as const,
  id: `${messageId}:${ord}`,
});
const carried = (runId: string, ord: number) => ({
  kind: 'host_run' as const,
  id: `${runId}:${ord}`,
});

interface Waiting {
  message_id: string;
  ord: number | null;
  file_json: string | null;
}

export function createMirroredFiles(deps: UploadResources, claims: UploadClaims): MirroredFiles {
  const { db, blobs, clock } = deps;
  const stored = db.conn.prepare(
    `select blob_id as blobId, name, mime, size_bytes as sizeBytes, width, height,
       duration_ms as durationMs, page_count as pageCount, flags
       from message_attachments where message_id = ? order by ord`,
  );
  const waiting = db.conn
    .prepare(
      'select file_json from mirror_blobs where message_id = ? and ord is not null order by ord',
    )
    .pluck();
  const images = db.conn.prepare(imageQuery(true));

  const here = (blobId: string) => blobs.info(blobId)?.status === 'ok';

  function attach(tx: WriteTx, messageId: string, ord: number, file: LinkFile) {
    tx.conn
      .prepare(
        `insert or ignore into message_attachments(message_id, ord, blob_id, name, mime, size_bytes,
           width, height, duration_ms, page_count, flags) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        messageId,
        ord,
        file.blobId,
        file.name,
        file.mime,
        file.sizeBytes,
        file.width ?? null,
        file.height ?? null,
        file.durationMs ?? null,
        file.pageCount ?? null,
        JSON.stringify(file.waveform ? { waveform: file.waveform } : {}),
      );
    blobs.addRef(tx, file.blobId, attachment(messageId, ord));
  }

  function wait(tx: WriteTx, messageId: string, blobId: string, ord?: number, file?: LinkFile) {
    tx.conn
      .prepare(
        'insert or ignore into mirror_blobs(message_id, blob_id, ord, file_json) values (?, ?, ?, ?)',
      )
      .run(messageId, blobId, ord ?? null, file ? JSON.stringify(file) : null);
  }

  /** The pictures inside the message, by the same rule as for a message of this Core. */
  function bindImages(tx: WriteTx, messageId: string) {
    const rows = images.all({ message: messageId }) as { owner_id: string; blob_id: string }[];
    for (const row of rows) {
      if (here(row.blob_id))
        blobs.addRef(tx, row.blob_id, { kind: 'image_block', id: row.owner_id });
      else wait(tx, messageId, row.blob_id);
    }
  }

  function bindFiles(tx: WriteTx, messageId: string, files: readonly LinkFile[]) {
    for (const [ord, file] of files.entries())
      if (here(file.blobId)) attach(tx, messageId, ord, file);
      else wait(tx, messageId, file.blobId, ord, file);
  }

  function describe(principal: Principal, uploads: readonly HeldUpload[]): LinkFile[] {
    if (uploads.length > MESSAGE_FILES) throw new KodaError('upload.too_large');
    const files = uploads.map(({ uploadId, waveform }) => {
      const { flags: _flags, uploadId: _id, ...file } = claims.inspect(principal, uploadId);
      const peaks = decodeFlags(receipt(db, principal, uploadId, clock.now()).flags).waveform;
      const drawn = file.mime.startsWith('audio/') ? (peaks ?? waveform) : undefined;
      return LinkFileSchema.parse({ ...file, ...(drawn ? { waveform: drawn } : {}) });
    });
    if (files.reduce((sum, file) => sum + file.sizeBytes, 0) > MESSAGE_BYTES)
      throw new KodaError('upload.too_large');
    return files;
  }

  function keep(tx: WriteTx, runIds: readonly string[], files: readonly LinkFile[]) {
    for (const runId of runIds)
      for (const [ord, file] of files.entries())
        if (here(file.blobId)) blobs.addRef(tx, file.blobId, carried(runId, ord));
  }

  function of(messageId: string): LinkFile[] {
    const ready = (stored.all(messageId) as Record<string, unknown>[]).map((row) => {
      const { flags, ...file } = row;
      const { waveform } = decodeFlags(String(flags));
      const known = Object.entries(file).filter(([, value]) => value !== null);
      return LinkFileSchema.parse({
        ...Object.fromEntries(known),
        ...(waveform ? { waveform } : {}),
      });
    });
    const missing = (waiting.all(messageId) as string[]).map((file) =>
      LinkFileSchema.parse(JSON.parse(file)),
    );
    return [...ready, ...missing];
  }

  return {
    describe,
    keep,
    of,
    hold(tx, principal, runIds, uploads) {
      const files = describe(principal, uploads);
      keep(tx, runIds, files);
      const [first] = runIds;
      if (!first) throw new KodaError('rpc.invalid_input');
      for (const [ord, { uploadId }] of uploads.entries())
        claims.claim(tx, principal, uploadId, carried(first, ord));
      return files;
    },
    drop(tx, runId) {
      const rows = tx.conn
        .prepare(
          "select blob_id, owner_id from blob_refs where owner_kind = 'host_run' and owner_id glob ?",
        )
        .all(`${runId}:*`) as { blob_id: string; owner_id: string }[];
      for (const row of rows)
        blobs.removeRef(tx, row.blob_id, { kind: 'host_run', id: row.owner_id });
    },
    bind(tx, messageId, files) {
      bindFiles(tx, messageId, files);
      bindImages(tx, messageId);
    },
    arrived(tx, blobId) {
      const rows = tx.conn
        .prepare('delete from mirror_blobs where blob_id = ? returning message_id, ord, file_json')
        .all(blobId) as Waiting[];
      for (const row of rows)
        if (row.ord === null || row.file_json === null) bindImages(tx, row.message_id);
        else attach(tx, row.message_id, row.ord, LinkFileSchema.parse(JSON.parse(row.file_json)));
      return [...new Set(rows.map((row) => row.message_id))];
    },
  };
}
