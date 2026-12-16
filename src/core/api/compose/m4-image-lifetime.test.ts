import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import sharp from 'sharp';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { sessionBlobs } from './runner-web';
import { desktopFixture, turn } from './m4-fixture';
const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
it('L14 §5.5: deleting a read_file message releases exactly its image step even after a second read', async () => {
  const t = await desktop();
  const { agent, conversationId } = await t.chat();
  const dir = agent.storage.outputDir;
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'card.jpg');
  writeFileSync(
    path,
    await sharp({ create: { width: 24, height: 24, channels: 3, background: 'blue' } })
      .jpeg()
      .toBuffer(),
  );
  async function read() {
    await t.load([
      turn([{ toolCall: { name: 'read_file', args: { path } } }]),
      turn([{ text: 'Done.' }]),
    ]);
    const {
      value: { runId },
    } = await t.client.sessions.send({
      conversationId,
      text: 'Read.',
      uploadIds: [],
      delivery: 'queue',
    });
    await t.waitForRun(runId);
    return t.db
      .prepare(
        "select s.session_id sessionId,s.message_id messageId, s.id stepId, r.blob_id blobId from steps s join blob_refs r on r.owner_kind='tool_result' and r.owner_id=s.id where s.run_id=?",
      )
      .get(runId) as {
      messageId: `msg_${string}`;
      sessionId: string;
      stepId: string;
      blobId: `blb_${string}`;
    };
  }
  const first = await read();
  const second = await read();
  expect(first.blobId).toBe(second.blobId);
  const owners = () =>
    t.db
      .prepare("select owner_id from blob_refs where blob_id=? and owner_kind='tool_result'")
      .pluck()
      .all(second.blobId);
  expect(owners()).toHaveLength(2);
  const allowed = sessionBlobs({ conn: t.db });
  expect(allowed(first.blobId, first.sessionId, agent.id)).toBe(true);
  expect(allowed(first.blobId, first.sessionId, 'other')).toBe(false);
  const deleted = t.db.prepare('update conversations set deleted_at=? where id=?');
  deleted.run(1, conversationId);
  expect(allowed(first.blobId, first.sessionId, agent.id)).toBe(false);
  expect(owners()).toHaveLength(2);
  deleted.run(null, conversationId);
  await expect(t.client.blobs.url({ blobId: first.blobId })).rejects.toMatchObject({
    code: 'blob.forbidden',
  });
  await t.client.messages.delete({ messageId: first.messageId });
  expect(owners()).toEqual([second.stepId]);
  await t.client.messages.delete({ messageId: second.messageId });
  expect(owners()).toEqual([]);
  expect(allowed(first.blobId, first.sessionId, agent.id)).toBe(false);
});
