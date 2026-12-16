import { expect, it } from 'vitest';
import { createMockCore, fixtureId } from '..';
import { fileUpload, installCrypto } from './test-files';
installCrypto();
const agentId = fixtureId('agt', 'nova'),
  conversationId = fixtureId('cnv', 'dm-nova');
const fixture = () => createMockCore({ params: new URLSearchParams('live=off') });
it('L07 AC 19: compacts only active turns, preserving messages and reporting estimated sections', async () => {
  const core = fixture(),
    c = core.client.context,
    query = { conversationId };
  const native = core.state.providers.models.find((m) => m.profile.runtime === 'native');
  if (!native) throw new Error('Native fixture missing');
  core.state.conversation(conversationId).modelId = native.id;
  const log = core.sim.sessions.log(conversationId);
  log.messages = [];
  await expect(c.compact(query)).rejects.toMatchObject({ code: 'context.nothing_to_compact' });
  await expect(c.summary({ compactionId: fixtureId('cmp', 'missing') })).rejects.toMatchObject({
    code: 'context.no_summary',
  });
  for (let n = 0; n < 3; n++) {
    core.sim.sessions.addMessage(log, { kind: 'user' }, [
      { type: 'text', markdown: ' apple'.repeat(2000) },
    ]);
    core.sim.sessions.addMessage(log, { kind: 'agent', agentId }, [
      { type: 'text', markdown: 'Received.' },
    ]);
  }
  const usage = await c.usage(query);
  expect(usage.source).toBe('estimate');
  expect((await c.inspect(query)).length).toBeGreaterThan(0);
  const {
    value: { compactionId },
  } = await c.compact(query);
  expect((await c.compactions(query)).items[0]).toMatchObject({
    id: compactionId,
    status: 'applied',
  });
  expect((await c.summary({ compactionId })).markdown).toContain('apple');
  expect((await c.usage(query)).usedTokens!).toBeLessThan(usage.usedTokens!);
  expect(log.messages).toHaveLength(6);
  core.dispose();
});
it('L14 AC 5: verifies attachment claims before consuming any and keeps their bytes with the message', async () => {
  const core = fixture(),
    c = core.client;
  const upload = await fileUpload(core, 'note.txt', 'hello');
  await expect(
    c.sessions.send({
      conversationId,
      delivery: 'queue',
      text: '',
      uploadIds: [upload.uploadId, 'missing'],
    }),
  ).rejects.toMatchObject({ code: 'upload.not_found' });
  const {
    value: { messageId },
  } = await c.sessions.send({
    conversationId,
    delivery: 'queue',
    text: '',
    uploadIds: [upload.uploadId],
  });
  expect(core.sim.sessions.find(messageId).stored.message.attachments?.[0]).toMatchObject({
    blobId: upload.blobId,
  });
  await c.uploads.cancel({ uploadId: upload.uploadId });
  expect((await c.blobs.read({ blobId: upload.blobId, offset: 0, length: 5 })).totalBytes).toBe(5);
  core.dispose();
});
it('reports missing voice routes and rejects unknown messages before rendering speech', async () => {
  const core = fixture(),
    v = core.client.voice;
  expect(await v.capabilities({ agentId })).toMatchObject({ dictation: false, speech: false });
  const upload = await fileUpload(core, 'note.txt', 'hello');
  await expect(v.transcribe({ upload })).rejects.toMatchObject({ code: 'voice.unavailable' });
  await expect(v.speak({ messageId: fixtureId('msg', 'absent') })).rejects.toMatchObject({
    code: 'blob.forbidden',
  });
  core.dispose();
});
