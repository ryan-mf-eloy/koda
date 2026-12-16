import { describe, expect, it, onTestFinished } from 'vitest';
import type { MessageEntity } from '@koda/contracts/entities/message';
import type { RunView } from '@koda/contracts/entities/session';
import { agentForm } from './real-core';
import { LEGS, type TransportFactory } from './transport';

const current = (message: MessageEntity) => message.branch !== 'rewound' && !message.notice;

async function open(factory: TransportFactory, ...answers: string[]) {
  const backend = await factory('team');
  onTestFinished(() => backend.close());
  const { client, model } = backend;
  if (!model) throw new Error('expected the active test model');
  await client.test.fakeModel.load({
    connectionId: model.providerId,
    script: {
      turns: answers.map((text) => ({ stream: [{ text }], usage: { input: 1, output: 1 } })),
    },
  });
  const form = { ...agentForm(model, 'ask'), name: 'History' };
  const { value: agent } = await client.agents.create({ form });
  const {
    value: { id: conversationId },
  } = await client.conversations.create({ kind: 'dm', agentIds: [agent.id] });
  const list = () => client.messages.list({ conversationId });
  async function completed(id: RunView['id']) {
    await expect
      .poll(async () => (await client.runs.get({ id })).state, { timeout: 15_000 })
      .toBe('completed');
    const messages = (await list()).items.filter(current);
    const answer = messages.at(-1);
    if (answer?.author.kind !== 'agent') throw new Error('expected an agent reply');
    return answer;
  }
  async function send(text: string) {
    const { value } = await client.sessions.send({
      conversationId,
      text,
      uploadIds: [],
      delivery: 'queue',
    });
    return { ...value, answer: await completed(value.runId) };
  }
  return { client, conversationId, list, completed, send };
}

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`version history on the ${leg.name} Core`, () => {
    it('L06 AC 23, 24, 71: a fork survives source rewind and clear, and the old transcript stays readable', async () => {
      const { client, conversationId, send, list } = await open(leg.factory, 'reply 1', 'reply 2');
      const first = await send('question 1');
      const later = await send('question 2');
      const original = await list();
      const { value: fork } = await client.conversations.fork({ fromMessageId: first.answer.id });
      expect(fork).toMatchObject({ origin: 'fork', parentConversationId: conversationId });
      const readFork = async () =>
        (await client.messages.list({ conversationId: fork.id })).items.filter(current);
      const copied = await readFork();
      expect(copied.map((row) => row.blocks)).toEqual(
        original.items.slice(0, 2).map((row) => row.blocks),
      );
      expect(copied.map((row) => row.id)).not.toContain(first.messageId);
      const rewind = (toMessageId: MessageEntity['id']) =>
        client.sessions.rewind({ conversationId, toMessageId, files: 'keep' });
      const { value: back } = await rewind(later.messageId);
      expect(back).toMatchObject({ composerText: 'question 2', restoredPaths: [] });
      expect((await list()).items.filter(current).map((row) => row.id)).toEqual([
        first.messageId,
        first.answer.id,
      ]);
      const active = async () =>
        (await client.sessions.list({ conversationId })).find((row) => row.status === 'active');
      expect(await active()).toMatchObject({
        id: back.sessionId,
        reason: 'rewind',
        seed: 'inherit',
      });
      const { value: ancestor } = await rewind(first.messageId);
      expect(ancestor.composerText).toBe('question 1');
      const folded = await list();
      expect(folded.items.filter(current)).toHaveLength(0);
      expect(folded.items.filter((row) => row.branch === 'rewound').map((row) => row.id)).toEqual(
        original.items.map((row) => row.id),
      );
      const { value: cleared } = await client.sessions.clear({ conversationId });
      expect(await active()).toMatchObject({
        id: cleared.sessionId,
        reason: 'clear',
        seed: 'empty',
      });
      await expect(rewind(first.messageId)).rejects.toMatchObject({ code: 'rewind.invalid_point' });
      expect((await list()).items.filter(current)).toHaveLength(0);
      const old = await client.messages.list({
        conversationId,
        sessionId: original.asOf.sessionId,
      });
      expect(old.items.map((row) => row.id)).toEqual(original.items.map((row) => row.id));
      const around = await client.messages.around({ conversationId, messageId: first.messageId });
      expect(around.items).toEqual(old.items);
      await expect(
        client.messages.list({ conversationId: fork.id, sessionId: original.asOf.sessionId }),
      ).rejects.toMatchObject({ code: 'session.not_found' });
      expect(await readFork()).toEqual(copied);
    });
  });
}
