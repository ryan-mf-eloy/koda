import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, turn, type Desktop } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
const subject = {
  kind: 'fact',
  title: 'Polar route',
  content: 'Stop at the heliotrope observatory.',
};
const guide = {
  name: 'polar-inventory',
  title: 'Polar inventory',
  description: 'Record polar inventory before departure.',
  scope: 'global',
  instructions: 'Include the specimen count in the report.',
};
const call = (name: string, args: object) => ({ toolCall: { name, args } });
const done = turn([{ text: 'Request handled.' }]);
const both = [
  turn([call('remember', { ...subject, pin: true })]),
  { when: { toolResultFor: 'remember' }, ...turn([call('create_skill', guide)]) },
  { when: { toolResultFor: 'create_skill' }, ...done },
];

async function ask(
  t: Desktop,
  conversationId: string,
  turns: object[],
  text = 'Prepare for the expedition.',
) {
  await t.load(turns);
  const {
    value: { runId },
  } = await t.client.sessions.send({ conversationId, text, uploadIds: [], delivery: 'queue' });
  await t.waitForRun(runId);
  const usage = t.db
    .prepare("SELECT count(*) FROM usage_events WHERE purpose='chat' AND run_id=?")
    .pluck()
    .get(runId);
  expect(usage).toBe(turns.length);
  return runId;
}

async function memoryBlocks(t: Desktop, conversationId: string) {
  const { items } = await t.client.messages.list({ conversationId });
  return items.flatMap((m) => m.blocks.filter((b) => b.type === 'memory'));
}
async function available(t: Desktop, agentId: string) {
  const memory = await t.client.memory.list({ agentId, scope: 'agent' });
  const skills = await t.client.skills.effective({ agentId });
  return {
    notes: memory.items.map((m) => m.title),
    skills: skills.filter((s) => s.available && s.skill.name === guide.name).map((s) => s.skill.id),
  };
}

async function pending(t: Desktop) {
  const { agent, conversationId } = await t.chat();
  const agentId = agent.id;
  const runId = await ask(t, conversationId, both);
  const { items } = await t.client.approvals.list({ state: 'pending' });
  expect(items).toHaveLength(2);
  const memory = items.find((a) => a.kind === 'memory.write')!;
  const skill = items.find((a) => a.kind === 'skill.write')!;
  const proposal = {
    runId,
    agentId,
    blocking: false,
    options: ['allow-once', 'deny'],
    alwaysOffered: false,
  };
  expect(memory).toMatchObject({ ...proposal, reasonCodes: ['pin_request'], toolName: 'remember' });
  expect(skill).toMatchObject({
    ...proposal,
    skillId: expect.any(String),
    details: { global: true },
    toolName: 'create_skill',
  });
  const notes = await t.client.memory.list({ agentId, status: 'pending' });
  expect(notes.items).toMatchObject([
    { ...subject, pinned: false, status: 'pending', source: 'agent', tainted: false },
  ]);
  const id = notes.items[0]!.id;
  const skillId = skill.skillId!;
  expect(await memoryBlocks(t, conversationId)).toMatchObject([
    { memoryId: id, status: 'pending' },
  ]);
  expect(await t.client.skills.get({ id: skillId })).toMatchObject(guide);
  expect(await available(t, agentId)).toEqual({ notes: [], skills: [] });
  return { agentId, conversationId, memory, skill, id, skillId };
}

describe(
  'L11 + L12 live proposals, prompts and non-blocking decisions',
  { timeout: 60_000 },
  () => {
    it('L11 AC 1: an ordinary untainted memory still requires approval under the agent ask ceiling', async () => {
      const t = await desktop();
      const { agent, conversationId } = await t.chat();
      await t.client.conversations.update({ id: conversationId, permissionMode: 'auto-edit' });
      await ask(t, conversationId, [turn([call('remember', subject)]), done]);
      const approvals = (await t.client.approvals.list({ state: 'pending' })).items;
      expect(approvals).toMatchObject([
        { kind: 'memory.write', blocking: false, reasonCodes: ['mode_ask'] },
      ]);
      expect((await t.client.memory.list({ agentId: agent.id })).items).toEqual([]);
      expect(await memoryBlocks(t, conversationId)).toMatchObject([{ status: 'pending' }]);
      await t.client.approvals.answer({ approvalId: approvals[0]!.id, answer: 'allow-once' });
      expect((await t.client.memory.list({ agentId: agent.id })).items).toMatchObject([
        { ...subject, status: 'active' },
      ]);
    });

    it('L11 §5.3: the owner keeps an edited proposal after approval, restart and a clean forget request', async () => {
      const t = await desktop();
      const { agent, conversationId } = await t.chat();
      const runId = await ask(t, conversationId, [turn([call('remember', subject)]), done]);
      const [original] = await memoryBlocks(t, conversationId);
      expect(original).toMatchObject({ status: 'pending', approvalId: expect.any(String) });
      const { items } = await t.client.memory.list({ agentId: agent.id, status: 'pending' });
      const id = items[0]!.id;
      expect(original!.memoryId).toBe(id);
      const content = 'Stop at the winter observatory.';
      await t.client.memory.update({ id, patch: { content } });
      const [replacement] = (await t.client.approvals.list({ state: 'pending' })).items;
      const approvalId = replacement!.id;
      expect(approvalId).not.toBe(original!.approvalId);
      expect(replacement!.details.rows).toContainEqual({
        labelKey: 'approval.memory.content',
        value: content,
      });
      expect(await memoryBlocks(t, conversationId)).toMatchObject([
        { memoryId: id, status: 'pending', approvalId },
      ]);
      const provenance = { approvalId, runId, conversationId, agentId: agent.id };
      expect(await t.client.memory.get({ id })).toMatchObject({
        status: 'pending',
        content,
        provenance,
      });
      await t.client.approvals.answer({ approvalId, answer: 'allow-once' });
      await t.restart();
      const owned = { id, content, provenance, source: 'user', status: 'active', pinned: false };
      expect(await t.client.memory.get({ id })).toMatchObject(owned);
      expect(await memoryBlocks(t, conversationId)).toMatchObject([
        { memoryId: id, status: 'saved', approvalId },
      ]);
      await ask(t, conversationId, [turn([call('forget_memory', { memory_id: id })]), done]);
      expect((await t.client.approvals.list({})).items).toMatchObject([
        { kind: 'memory.delete', reasonCodes: expect.arrayContaining(['protected_record']) },
      ]);
      expect(await t.client.memory.get({ id })).toMatchObject(owned);
    });

    it('L11 AC 1: a clean write carries original provenance, a saved message block and one durable memory', async () => {
      const t = await desktop();
      const { agent, conversationId } = await t.chat('Rune', 'auto-edit');
      const runId = await ask(t, conversationId, [turn([call('remember', subject)]), done]);
      const { items, asOf } = await t.client.messages.list({ conversationId });
      const assistant = items.find((m) => m.blocks.some((b) => b.type === 'memory'));
      const notes = await t.client.memory.list({ agentId: agent.id });
      expect(notes.items).toMatchObject([
        { ...subject, source: 'agent', status: 'active', tainted: false, pinned: false },
      ]);
      const id = notes.items[0]!.id;
      expect(assistant?.blocks.filter((b) => b.type === 'memory')).toMatchObject([
        { status: 'saved', memoryId: id, text: subject.title },
      ]);
      const saved = await t.client.memory.get({ id });
      expect(saved.provenance).toMatchObject({
        agentId: agent.id,
        runId,
        conversationId,
        sessionId: asOf.sessionId,
        messageId: assistant!.id,
      });
      expect((await t.client.approvals.list({})).items).toEqual([]);
      await t.restart();
      expect(await t.client.memory.get({ id })).toEqual(saved);
      expect(await memoryBlocks(t, conversationId)).toMatchObject([
        { memoryId: id, status: 'saved' },
      ]);
    });

    it('L12 AC 18: after restart only the separately approved pin and global skill reach a new session', async () => {
      const t = await desktop();
      const { agentId, conversationId, memory, skill, id, skillId } = await pending(t);
      await t.restart();
      const input = { approvalId: memory.id, answer: 'allow-once' as const };
      await t.client.approvals.answer(input);
      await t.client.approvals.answer(input);
      expect(await available(t, agentId)).toEqual({ notes: [subject.title], skills: [] });
      expect(await t.client.memory.get({ id })).toMatchObject({
        status: 'active',
        pinned: true,
        provenance: { approvalId: memory.id },
      });
      expect(await memoryBlocks(t, conversationId)).toMatchObject([
        { status: 'saved', memoryId: id },
      ]);
      await t.client.approvals.answer({ ...input, approvalId: skill.id });
      expect(await t.client.skills.get({ id: skillId })).toMatchObject({
        ...guide,
        scriptsTrusted: false,
        versions: [{ version: 1, author: 'agent' }],
      });
      expect(await available(t, agentId)).toEqual({ notes: [subject.title], skills: [skillId] });
      await t.client.sessions.clear({ conversationId });
      await ask(t, conversationId, [done], 'What are my expedition notes?');
      const prompt = JSON.stringify((await t.calls()).map((c) => c['prompt']));
      expect(prompt).toContain(subject.content);
      expect(prompt).toContain(guide.name);
      expect(prompt).not.toContain(guide.instructions);
    });

    it('denial resolves both cards, removes implicit access, and never re-injects the proposals after clear', async () => {
      const t = await desktop();
      const { agentId, conversationId, memory, skill, id } = await pending(t);
      for (const { id: approvalId } of [skill, memory]) {
        await t.client.approvals.answer({ approvalId, answer: 'deny' });
        await expect(
          t.client.approvals.answer({ approvalId, answer: 'allow-once' }),
        ).rejects.toMatchObject({ code: 'approval.already_resolved' });
      }
      await expect(t.client.memory.get({ id })).rejects.toMatchObject({ code: 'memory.not_found' });
      expect(t.db.prepare('SELECT status,pinned FROM memories WHERE id=?').get(id)).toEqual({
        status: 'rejected',
        pinned: 0,
      });
      expect(await memoryBlocks(t, conversationId)).toMatchObject([
        { status: 'rejected', memoryId: id },
      ]);
      expect((await t.client.approvals.list({})).items).toHaveLength(0);
      await t.restart();
      expect(await available(t, agentId)).toEqual({ notes: [], skills: [] });
      await t.client.sessions.clear({ conversationId });
      await ask(t, conversationId, [done], 'Remind me of our route.');
      const prompt = JSON.stringify((await t.calls()).map((c) => c['prompt']));
      expect(prompt).not.toContain(subject.content);
      expect(prompt).not.toContain(guide.name);
    });
  },
);
