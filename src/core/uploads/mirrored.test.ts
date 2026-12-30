import { afterEach, beforeEach, expect, it } from 'vitest';
import type { LinkFile } from '@koda/contracts/link/shared';
import { migratedTestDb, seedSession, type MigratedTestDb } from '../db/testing';
import { testUpload } from './test-upload';
import { accessible, addMessage, fakeVoice } from './test-message';
import { createBlobAccess } from './blobs';
import { createAttachments } from './attachments';
import { createMirroredFiles } from './mirrored';

let t: MigratedTestDb;
let u: ReturnType<typeof testUpload>;
let files: ReturnType<typeof createMirroredFiles>;
let att: ReturnType<typeof createAttachments>;
let voice: ReturnType<typeof fakeVoice>;
let messageId: string;
const RUNS = ['run_01J0000000000000000000000A', 'run_01J0000000000000000000000B'];
const FAR = `blb_${'a'.repeat(64)}`;

beforeEach(() => {
  t = migratedTestDb();
  u = testUpload(t);
  messageId = addMessage(u, seedSession(t.db, t.ids));
  voice = fakeVoice(u, t.logger);
  files = createMirroredFiles(u.deps, u.api.claims);
  att = createAttachments(u.deps, u.api.claims, createBlobAccess(u.deps, accessible), {
    visibility: accessible,
    provider: voice.provider,
    appendTranscript() {},
    truncate: (text) => ({ text, truncated: false }),
  });
});
afterEach(async () => {
  voice.close();
  await u.close();
  t.close();
});

const refs = (blobId: string) => u.deps.blobs.info(blobId)?.refs;
const blobs = () => t.db.conn.prepare('select * from blobs order by id').all();
const far = (blobId = FAR): LinkFile =>
  ({ blobId, name: 'plan.pdf', mime: 'application/pdf', sizeBytes: 9 }) as LinkFile;

it('L24b §5.25: a file belongs to the runs that carry it until its message comes back', async () => {
  const { uploadId, blobId } = await u.put(Buffer.from('identical'));
  const held = t.db.write((tx) => files.hold(tx, 'local-desktop', RUNS, [{ uploadId }]));
  expect(held).toMatchObject([{ blobId, name: 'file.txt', sizeBytes: 9 }]);
  expect(refs(blobId)).toBe(2);
  // The upload is used up: nobody else can send it.
  expect(() => t.db.write((tx) => files.hold(tx, 'local-desktop', RUNS, [{ uploadId }]))).toThrow();

  t.db.write((tx) => {
    files.bind(tx, messageId, held);
    for (const run of RUNS) files.drop(tx, run);
  });
  expect(refs(blobId)).toBe(1);
  expect(att.list(messageId)).toMatchObject([{ blobId, name: 'file.txt' }]);
  expect(files.of(messageId)).toEqual(held);
});

it('L24b AC 72: a file that is not here waits for its bytes, and no row says that it is here', async () => {
  const before = blobs();
  t.db.write((tx) => files.bind(tx, messageId, [far()]));
  expect(blobs()).toEqual(before);
  expect(att.list(messageId)).toMatchObject([{ blobId: FAR, name: 'plan.pdf', sizeBytes: 9 }]);
  expect(files.of(messageId)).toEqual([far()]);
  expect(t.db.write((tx) => files.arrived(tx, `blb_${'b'.repeat(64)}`))).toEqual([]);
});

it('L24b AC 72: bytes that arrive belong to every message that waited for them', async () => {
  const { uploadId, blobId } = await u.put(Buffer.from('the plan'));
  // The first message names them before they are here.
  const file = far(blobId);
  t.db.conn
    .prepare('insert into mirror_blobs(message_id, blob_id, ord, file_json) values (?, ?, 0, ?)')
    .run(messageId, blobId, JSON.stringify(file));
  expect(t.db.write((tx) => files.arrived(tx, blobId))).toEqual([messageId]);
  expect(t.db.conn.prepare('select count(*) from mirror_blobs').pluck().get()).toBe(0);
  expect(att.list(messageId)).toMatchObject([{ blobId, name: 'plan.pdf' }]);
  expect(uploadId).toBeTruthy();
});

it('a deleted message lets go of the files that still wait', () => {
  t.db.write((tx) => files.bind(tx, messageId, [far()]));
  t.db.write((tx) => att.release(tx, messageId));
  expect(files.of(messageId)).toEqual([]);
  expect(att.list(messageId)).toEqual([]);
});
