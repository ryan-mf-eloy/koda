import * as z from 'zod';
import { MessageAttachmentSchema } from '@koda/contracts/entities/message';
import { AudioBlockSchema } from '@koda/contracts/entities/message-blocks';
import { ModelIdSchema } from '@koda/contracts/entities/model';
import { UploadRefSchema } from '@koda/contracts/entities/uploads';
import type { WriteTx } from '../db';
import { KodaError } from '../kernel';
import { blobUrl } from './blobs';
import { decodeFlags, receipt } from './receipts';
import { FILE_BYTES, MESSAGE_BYTES } from './media-schema';
import type { Attachments, UploadClaims } from './ports';
import type { UploadResources } from './resources';
import type { BlobVisibility } from './blob-owners';

const row = UploadRefSchema.pick({ name: true, mime: true, blobId: true }).extend({
  ord: z.int().min(0).max(9),
  sizeBytes: z.int().nonnegative().max(FILE_BYTES),
  width: z.int().nonnegative().nullable(),
  height: z.int().nonnegative().nullable(),
  durationMs: z.int().nonnegative().nullable(),
  pageCount: z.int().nonnegative().nullable(),
  flags: z.string().max(8192),
});
export type FileRow = z.infer<typeof row>;
const location = z.object({
  conversationId: z.string(),
  agentId: z.string().nullable(),
  bridge: z.int(),
});
export type Location = z.infer<typeof location>;
export function messageLocation(deps: UploadResources, messageId: string) {
  const result = deps.db.conn
    .prepare(
      `SELECT c.id AS conversationId,c.lead_agent_id AS agentId,
    (c.origin='bridge' AND m.author_kind='user') AS bridge FROM messages m JOIN conversations c ON c.id=m.conversation_id
    WHERE m.id=? AND m.status!='deleted'`,
    )
    .get(messageId);
  const found = location.safeParse(result);
  if (!found.success) throw new KodaError('blob.forbidden');
  return found.data;
}
const owner = (id: string, index: number) => ({
  kind: 'attachment' as const,
  id: id + ':' + index,
});

export function attachmentStore(
  deps: UploadResources,
  claims: UploadClaims,
  visibility: BlobVisibility,
) {
  const { blobs, db, clock, quota } = deps;
  const rows = db.conn
    .prepare(`SELECT ord,blob_id AS blobId,name,mime,size_bytes AS sizeBytes,width,height,
  duration_ms AS durationMs,page_count AS pageCount,flags FROM message_attachments WHERE message_id=? ORDER BY ord`);
  const files = (id: string) => rows.all(id).map((r) => row.parse(r));
  const insert = db.conn
    .prepare(`INSERT INTO message_attachments(message_id,ord,blob_id,name,mime,size_bytes,width,height,duration_ms,page_count,flags)
  VALUES(@messageId,@ord,@blobId,@name,@mime,@sizeBytes,@width,@height,@durationMs,@pageCount,@flags)`);
  function charge(tx: WriteTx, messageId: string, bytes: number) {
    if (!bytes) return;
    const info = messageLocation(deps, messageId);
    if (info.bridge && info.agentId) quota.applyDelta(tx, info.agentId, { artifacts: bytes });
  }
  const attach: Attachments['attach'] = (tx, principal, id, uploads, choices) => {
    if (!uploads.length) return;
    if (uploads.length > 10) throw new KodaError('upload.too_large');
    const location = messageLocation(deps, id);
    if (
      principal !== 'local-desktop' &&
      principal !== 'system' &&
      !visibility.conversation(principal, location.conversationId)
    )
      throw new KodaError('blob.forbidden');
    const refs = uploads.map(({ uploadId }) => claims.inspect(principal, uploadId));
    const bytes = refs.reduce((sum, file) => sum + file.sizeBytes, 0);
    if (bytes > MESSAGE_BYTES) throw new KodaError('upload.too_large');
    refs.forEach(
      (
        { uploadId, mime, flags, blobId, name, sizeBytes, width, height, durationMs, pageCount },
        ord,
      ) => {
        const meta = decodeFlags(receipt(tx, principal, uploadId, clock.now()).flags);
        const transcribeWith = choices?.get(ord);
        const audio = mime.startsWith('audio/');
        if (transcribeWith && (!audio || !ModelIdSchema.safeParse(transcribeWith).success))
          throw new KodaError('rpc.invalid_input');
        claims.claim(tx, principal, uploadId, owner(id, ord));
        const privateFlags = {
          ...flags,
          waveform: meta.waveform,
          transcribeWith,
          bridgeVoice: location.bridge && audio ? true : undefined,
        };
        insert.run({
          messageId: id,
          ord,
          blobId,
          name,
          mime,
          sizeBytes,
          width: width ?? null,
          height: height ?? null,
          durationMs: durationMs ?? null,
          pageCount: pageCount ?? null,
          flags: JSON.stringify(privateFlags),
        });
      },
    );
    charge(tx, id, bytes);
  };
  function audioRefs(id: string) {
    return db.conn
      .prepare(
        `SELECT owner_id,blob_id FROM blob_refs WHERE owner_kind='audio_block' AND substr(owner_id,1,?)=?`,
      )
      .all(id.length + 1, id + ':')
      .map((v) => z.object({ owner_id: z.string(), blob_id: z.string() }).parse(v));
  }
  function release(tx: WriteTx, id: string) {
    const all = files(id);
    charge(tx, id, -all.reduce((sum, file) => sum + file.sizeBytes, 0));
    for (const file of all) blobs.removeRef(tx, file.blobId, owner(id, file.ord));
    for (const ref of audioRefs(id))
      blobs.removeRef(tx, ref.blob_id, { kind: 'audio_block', id: ref.owner_id });
    tx.conn.prepare('DELETE FROM message_attachments WHERE message_id=?').run(id);
  }
  function copy(tx: WriteTx, sourceId: string, id: string) {
    const all = files(sourceId);
    charge(
      tx,
      id,
      all.reduce((sum, file) => sum + file.sizeBytes, 0),
    );
    for (const file of all) {
      const { flags, waveform, bridgeVoice } = decodeFlags(file.flags);
      insert.run({
        ...file,
        messageId: id,
        flags: JSON.stringify({ ...flags, waveform, bridgeVoice }),
      });
      blobs.addRef(tx, file.blobId, owner(id, file.ord));
    }
    for (const ref of audioRefs(sourceId))
      blobs.addRef(tx, ref.blob_id, {
        kind: 'audio_block',
        id: id + ref.owner_id.slice(sourceId.length),
      });
  }
  const list: Attachments['list'] = (id) =>
    files(id).map((file) =>
      MessageAttachmentSchema.parse({
        ...file,
        url: blobUrl(file.blobId, file.mime.startsWith('image/') ? 'display-image' : undefined),
        width: file.width ?? undefined,
        height: file.height ?? undefined,
        pageCount: file.pageCount ?? undefined,
        durationMs: file.durationMs ?? undefined,
        flags: decodeFlags(file.flags).flags,
      }),
    );
  const audio: Attachments['audio'] = (id) =>
    files(id).flatMap((file) => {
      const { waveform } = decodeFlags(file.flags);
      if (!waveform || !file.durationMs || !file.mime.startsWith('audio/')) return [];
      return [
        AudioBlockSchema.parse({
          type: 'audio',
          blobId: file.blobId,
          src: blobUrl(file.blobId),
          title: file.name.slice(0, 500),
          waveform,
          durationSeconds: Math.round(file.durationMs / 1000),
        }),
      ];
    });
  return { attach, release, copy, list, audio, files };
}
export type AttachmentStore = ReturnType<typeof attachmentStore>;
