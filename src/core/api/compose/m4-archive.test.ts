import { join } from 'node:path';
import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { pcm } from '../../../../test/fixtures/pcm';
import { desktopFixture, turn, upload, type Desktop } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
const response = (text: string) => turn([{ text }]);

async function archive(t: Desktop) {
  const { agent, conversationId } = await t.chat('Voyager');
  const ignored = await t.chat('Stay here');
  const bytes = pcm(1);
  const waveform = [0.5, ...Array<number>(62).fill(0), 0.25];
  const file = await upload(t.client, 'archive.wav', bytes, waveform);
  await t.load([response('Archived answer'), response('Noted')]);
  const first = (
    await t.client.sessions.send({
      conversationId,
      text: 'Archived question',
      uploadIds: [file.uploadId],
      delivery: 'queue',
    })
  ).value;
  await t.waitForRun(first.runId);
  const second = (
    await t.client.sessions.send({
      conversationId,
      text: 'Archived reply',
      uploadIds: [],
      replyToId: first.messageId,
      delivery: 'queue',
    })
  ).value;
  await t.waitForRun(second.runId);
  const page = await t.client.messages.list({ conversationId });
  const path = join(t.home, 'voyage.zip');
  t.dialogs.save = path;
  t.dialogs.confirmed = true;
  const job = await t.client.storage.export({
    destination: { pick: true },
    includeWorkspaceFiles: false,
  });
  await t.waitForJob(job.value.jobId);
  return {
    agentId: agent.id,
    ignored: ignored.agent.id,
    conversationId,
    page,
    bytes,
    waveform,
    blobId: file.blobId,
    path,
  };
}

type Archive = Awaited<ReturnType<typeof archive>>;

async function importReview(t: Desktop, source: Archive) {
  const { storage, agents } = t.client;
  const archive = await t.grant(source.path);
  const { value: info } = await storage.inspectImport({ archive });
  expect(info.agents.map((a) => a.id)).toEqual(
    expect.arrayContaining([source.agentId, source.ignored]),
  );
  const input = {
    archiveId: info.archiveId,
    agentIds: [source.agentId],
    include: { memory: false, knowledgeFiles: false, conversations: true },
  };
  await expect(t.other.storage.importAgents(input)).rejects.toMatchObject({
    code: 'path.grant_invalid',
  });
  const {
    value: { jobId },
  } = await storage.importAgents(input);
  await t.waitForJob(jobId);
  expect((await t.other.agents.importReviews({ jobId })).items).toEqual([]);
  const { items } = await agents.importReviews({ jobId });
  expect(items).toMatchObject([{ jobId, name: 'Voyager', conversationCount: 1 }]);
  const review = items[0]!;
  expect(review.conversationBytes).toBeGreaterThan(source.bytes.length);
  await expect(
    t.client.blobs.read({ blobId: source.blobId, offset: 0, length: 8 }),
  ).rejects.toMatchObject({ code: 'blob.forbidden' });
  const { value: agent } = await agents.importCommit({
    importId: review.importId,
    name: 'Explorer',
    acceptSkills: [],
    trustScripts: [],
    acceptMemory: 'none',
    pinMemory: [],
  });
  expect(agent.id).not.toBe(source.agentId);
  expect(agent).toMatchObject({
    modelId: t.model.modelId,
    providerId: t.model.providerId,
    permissions: { mode: 'ask', externalMemory: 'off', externalKnowledge: false },
  });
  expect((await agents.importReviews({ jobId })).items).toEqual([]);
  expect(
    t.db
      .prepare(
        "SELECT count(*) FROM blob_refs WHERE owner_kind='export' AND owner_id LIKE 'agent-import:%'",
      )
      .pluck()
      .get(),
  ).toBe(0);
  return agent.id;
}

function taint(t: Desktop, id: string) {
  return t.db.prepare('SELECT state FROM session_taint WHERE session_id=?').pluck().get(id);
}

async function copiedHistory(t: Desktop, source: Archive, id: string) {
  const { client } = t;
  const imported = (await client.conversations.list({ status: 'archived' })).items;
  expect(imported).toMatchObject([{ leadAgentId: id, origin: 'import', status: 'archived' }]);
  const conversationId = imported[0]!.id;
  expect(conversationId).not.toBe(source.conversationId);
  const page = await client.messages.list({ conversationId });
  expect(page.asOf.sessionId).not.toBe(source.page.asOf.sessionId);
  expect(taint(t, page.asOf.sessionId)).toBe('tainted');
  const ids = new Set(source.page.items.map((m) => m.id));
  expect(page.items.some((m) => ids.has(m.id))).toBe(false);
  const users = page.items.filter((m) => m.author.kind === 'user');
  expect(users).toHaveLength(2);
  expect(users[1]?.replyToId).toBe(users[0]!.id);
  expect(users[0]?.attachments).toMatchObject([{ blobId: source.blobId, name: 'archive.wav' }]);
  expect(users[0]?.blocks.filter((b) => b.type === 'audio')).toMatchObject([
    { blobId: source.blobId, waveform: source.waveform, durationSeconds: 1 },
  ]);
  await expect(
    client.sessions.send({ conversationId, text: 'Continue', uploadIds: [], delivery: 'queue' }),
  ).rejects.toMatchObject({ code: 'conversation.read_only' });
  expect(
    t.db.prepare('SELECT count(*) FROM runs WHERE conversation_id=?').pluck().get(conversationId),
  ).toBe(0);
  const copied = (await client.conversations.fork({ fromMessageId: users[1]!.id })).value;
  return copied.id;
}

it(
  'L02 §5.10 and L09 AC 58: a reviewed archive restores replies and voice across installations, then a fork trusts only new input',
  { timeout: 60_000 },
  async () => {
    const original = await desktop();
    const source = await archive(original);
    const target = await desktop(original.clock.now() + 3_600_000);
    const existing = await target.chat('Existing');
    const id = await importReview(target, source);
    expect((await target.client.agents.get({ id: existing.agent.id })).name).toBe('Existing');
    expect(
      target.db.prepare('SELECT count(*) FROM agents WHERE id=?').pluck().get(source.ignored),
    ).toBe(0);
    const conversationId = await copiedHistory(target, source, id);
    await target.restart();
    await target.client.sessions.rebuildProjection({});
    const { asOf, items } = await target.client.messages.list({ conversationId });
    expect(taint(target, asOf.sessionId)).toBe('tainted');
    const users = items.filter((m) => m.author.kind === 'user');
    expect(users).toHaveLength(2);
    expect(users[1]?.replyToId).toBe(users[0]!.id);
    const read = await target.client.blobs.read({
      blobId: source.blobId,
      offset: 0,
      length: source.bytes.length,
    });
    expect(Buffer.from(read.bytes, 'base64').equals(source.bytes)).toBe(true);
    await target.load([response('Safe continuation')]);
    const sent = await target.client.sessions.send({
      conversationId,
      text: 'Fresh question',
      uploadIds: [],
      delivery: 'queue',
    });
    await target.waitForRun(sent.value.runId);
    const prompt = (await target.calls()).find((c) =>
      JSON.stringify(c['prompt']).includes('Archived answer'),
    )?.['prompt'] as { role: string; content: unknown }[];
    expect(prompt).toBeDefined();
    for (const sample of [
      'Archived question',
      'Archived answer',
      'Archived reply',
      'Fresh question',
    ]) {
      const part = prompt.find((m) => JSON.stringify(m.content).includes(sample));
      expect(part?.role).toBe(sample === 'Archived answer' ? 'assistant' : 'user');
      const wrapped = JSON.stringify(part?.content).includes('import:msg_');
      expect(wrapped).toBe(sample !== 'Fresh question');
    }
  },
);
