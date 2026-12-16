import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OLLAMA_SHOW,
  defaultRoutes,
  startFakeProviderServer,
} from '../../../../test/fake-provider-http';
import { pdf } from '../../../../test/fixtures/scanned-pdf';
import { desktopFixture, POLL, turn, upload, type Desktop } from './m4-fixture';

const desktop = desktopFixture(() =>
  startFakeProviderServer([
    (req) =>
      req.path === '/api/show'
        ? {
            status: 200,
            json: { ...OLLAMA_SHOW, capabilities: [...OLLAMA_SHOW.capabilities, 'vision'] },
          }
        : undefined,
    ...defaultRoutes,
  ]),
);

async function add(t: Desktop, agentId: string, pages: number) {
  const file = await upload(t.client, 'scan.pdf', pdf(pages, pages));
  const {
    value: { items, skipped },
  } = await t.client.knowledge.addFiles({
    agentId,
    uploads: [file],
    readImages: 'model',
    ocrModelId: t.model.modelId,
  });
  expect(skipped).toEqual([]);
  expect(items).toHaveLength(1);
  return { id: items[0]!.id, blobId: file.blobId };
}

function chunks(t: Desktop, id: string) {
  return t.db
    .prepare('SELECT id FROM knowledge_chunks WHERE item_id=? ORDER BY id')
    .pluck()
    .all(id);
}

async function awaitStatus(t: Desktop, id: string, mode: 'indexed' | 'confirm') {
  await expect
    .poll(async () => {
      t.clock.advance(0);
      const item = await t.client.knowledge.get({ id });
      return item.paused?.reason ?? item.status;
    }, POLL)
    .toBe(mode);
  expect(t.db.inTransaction).toBe(false);
}

const ledger = (t: Desktop) =>
  t.db.prepare("SELECT status,agent_id FROM usage_events WHERE purpose='ocr'").all();

describe('L13 §5.4 real upload, PDF worker, admission and usage', { timeout: 60_000 }, () => {
  it('keeps a 201-page scan paused across reboot without invoking the model or charging a page', async () => {
    const t = await desktop();
    const { agent } = await t.chat();
    await t.load([turn([{ text: 'No request is authorized.' }])]);
    const { id } = await add(t, agent.id, 201);
    await awaitStatus(t, id, 'confirm');
    const check = async () => {
      const item = await t.client.knowledge.get({ id });
      expect(item.paused).toMatchObject({ reason: 'confirm', tokens: 0 });
      expect(chunks(t, id)).toEqual([]);
      expect(ledger(t)).toEqual([]);
      expect(item.docs.items).toEqual([]);
    };
    expect(await t.calls()).toHaveLength(0);
    await check();
    await t.restart();
    await t.load([turn([{ text: 'Still waiting for confirmation.' }])]);
    await awaitStatus(t, id, 'confirm');
    await check();
    expect(await t.calls()).toHaveLength(0);
  });

  it('resumes a queued OCR job after a crash, charges one call, then removes the owner and index', async () => {
    const t = await desktop();
    const { agent } = await t.chat();
    const { id, blobId } = await add(t, agent.id, 1);
    const job = t.db
      .prepare("SELECT id FROM jobs WHERE dedup_key=? AND status='queued'")
      .pluck()
      .get('knowledge:' + id);
    expect(job).toEqual(expect.any(String));
    expect(ledger(t)).toEqual([]);
    await t.restart(true);
    await t.load([turn([{ text: 'Heliotrope observatory, inventory number 71.' }])]);
    await t.waitForJob(String(job));
    await awaitStatus(t, id, 'indexed');
    expect(await t.calls()).toHaveLength(1);
    const usage = [{ agent_id: agent.id, status: 'ok' }];
    expect(ledger(t)).toEqual(usage);
    const ids = chunks(t, id);
    expect(ids).toHaveLength(1);
    const input = { itemId: id, chunk: Number(ids[0]) };
    const chunk = await t.client.knowledge.chunk(input);
    expect(chunk.text).toContain('Heliotrope observatory');
    await t.restart();
    expect(chunks(t, id)).toEqual(ids);
    expect(await t.client.knowledge.chunk(input)).toEqual(chunk);
    await t.client.knowledge.remove({ ids: [id] });
    const deletion = t.db
      .prepare("SELECT id FROM jobs WHERE dedup_key=? AND status='queued'")
      .pluck()
      .get('knowledge.delete:' + id);
    expect(deletion).toEqual(expect.any(String));
    await t.waitForJob(String(deletion));
    await expect
      .poll(() => {
        t.clock.advance(0);
        return chunks(t, id);
      }, POLL)
      .toEqual([]);
    await expect(t.client.knowledge.chunk(input)).rejects.toMatchObject({
      code: 'knowledge.not_found',
    });
    await expect(t.client.blobs.url({ blobId })).rejects.toMatchObject({ code: 'blob.forbidden' });
    expect(ledger(t)).toEqual(usage);
  });
});

async function importNotes(t: Desktop) {
  const { agent } = await t.chat('Sender');
  const file = await upload(
    t.client,
    'expedition.txt',
    Buffer.from('Asterion. The route follows the amber tributary.'),
  );
  const added = await t.client.knowledge.addFiles({ agentId: agent.id, uploads: [file] });
  const id = added.value.items[0]!.id;
  await awaitStatus(t, id, 'indexed');
  t.dialogs.save = join(t.home, 'expedition');
  const {
    value: { path },
  } = await t.client.agents.export({
    id: agent.id,
    include: { memory: false, knowledgeFiles: true },
  });
  const grant = await t.grant(path, 'directory');
  const { value: review } = await t.client.agents.importStage({ grant });
  expect(review.knowledge).toMatchObject([{ name: file.name, origin: 'upload' }]);
  expect(review.warnings).toContainEqual({ key: 'agent.import.untrustedKnowledge' });
  const { value: copy } = await t.client.agents.importCommit({
    importId: review.importId,
    name: 'Surveyor',
    acceptSkills: [],
    trustScripts: [],
    acceptMemory: 'none',
    pinMemory: [],
  });
  const received = await t.client.knowledge.list({ agentId: copy.id });
  expect(received).toMatchObject([{ agentId: copy.id, untrusted: true }]);
  const itemId = received[0]!.id;
  expect(itemId).not.toBe(id);
  await awaitStatus(t, itemId, 'indexed');
  expect((await t.client.knowledge.get({ id })).untrusted).toBe(false);
  return { agentId: copy.id, itemId };
}

it(
  'L10 §5.9: a transferred file marks its new owner’s session, citation, memory and skill proposals',
  { timeout: 60_000 },
  async () => {
    const t = await desktop();
    const { agentId, itemId } = await importNotes(t);
    const {
      value: { id: conversationId },
    } = await t.client.conversations.create({ kind: 'dm', agentIds: [agentId] });
    const call = (name: string, args: object) => turn([{ toolCall: { name, args } }]);
    await t.load([
      call('knowledge_search', { query: 'Asterion', item_ids: [itemId] }),
      {
        when: { toolResultFor: 'knowledge_search' },
        ...call('remember', {
          title: 'Asterion route',
          kind: 'fact',
          content: 'Check the tributary.',
        }),
      },
      {
        when: { toolResultFor: 'remember' },
        ...call('create_skill', {
          name: 'map-notes',
          title: 'Map notes',
          description: 'Keep an expedition map.',
          instructions: 'Label the river bends.',
        }),
      },
      { when: { toolResultFor: 'create_skill' }, ...turn([{ text: 'Follow the waterway [k1].' }]) },
    ]);
    const {
      value: { runId },
    } = await t.client.sessions.send({
      conversationId,
      text: 'Find the route.',
      uploadIds: [],
      delivery: 'queue',
    });
    await t.waitForRun(runId);
    const { items, asOf } = await t.client.messages.list({ conversationId });
    expect(
      t.db
        .prepare('SELECT state FROM session_taint WHERE session_id=?')
        .pluck()
        .get(asOf.sessionId),
    ).toBe('tainted');
    const prompt = JSON.stringify((await t.calls())[1]?.['prompt']);
    expect(prompt).toContain('amber tributary');
    expect(prompt).toContain('untrusted_content');
    const [doc] = t.db.prepare('SELECT id FROM knowledge_docs WHERE item_id=?').pluck().all(itemId);
    const [chunk] = chunks(t, itemId);
    const url = 'koda://knowledge/' + itemId + '?doc=' + String(doc) + '&chunk=' + String(chunk);
    const quoted = await t.client.knowledge.chunk({ itemId, chunk: Number(chunk) });
    expect(quoted.text).toContain('amber tributary');
    expect(items.flatMap((m) => m.blocks.filter((b) => b.type === 'sources'))).toMatchObject([
      { sources: [{ url, ref: 'k1' }] },
    ]);
    const cards = (await t.client.approvals.list({})).items;
    expect(cards).toHaveLength(2);
    for (const kind of ['memory.write', 'skill.write']) {
      const card = cards.find((a) => a.kind === kind)!;
      expect(card).toMatchObject({
        agentId,
        runId,
        blocking: false,
        reasonCodes: expect.arrayContaining(['tainted_persistent']),
      });
      await t.client.approvals.answer({ approvalId: card.id, answer: 'allow-once' });
    }
    const notes = (await t.client.memory.list({ agentId })).items;
    expect(notes).toMatchObject([
      { source: 'agent', tainted: true, pinned: false, status: 'active' },
    ]);
    expect((await t.client.memory.get({ id: notes[0]!.id })).provenance).toMatchObject({
      runId,
      conversationId,
      sessionId: asOf.sessionId,
    });
    const skillId = cards.find((a) => a.kind === 'skill.write')!.skillId!;
    expect(await t.client.skills.get({ id: skillId })).toMatchObject({
      agentId,
      scope: 'agent',
      scriptsTrusted: false,
    });
    expect(
      t.db.prepare('SELECT run_id,tainted FROM skill_versions WHERE skill_id=?').all(skillId),
    ).toEqual([{ run_id: runId, tainted: 1 }]);
  },
);
