import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, turn } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));

it('L11 AC 9: keeps scoped pins across restart before the first embedding download', async () => {
  const t = await desktop();
  const { agent } = await t.chat();
  const { agent: other } = await t.chat('Navigator');
  const note = {
    kind: 'fact',
    title: 'Ithaca',
    content: 'Take the west passage.',
    pinned: true,
  } as const;
  await t.client.memory.create({ ...note, scope: 'agent', agentId: agent.id });
  await t.restart();
  expect(await t.client.memory.embeddingStatus({})).toMatchObject({
    active: null,
    building: null,
    mode: 'text-only',
  });
  expect((await t.client.memory.list({ scope: 'agent', agentId: agent.id })).items).toMatchObject([
    note,
  ]);
  expect((await t.client.memory.list({ scope: 'agent', agentId: other.id })).items).toEqual([]);
});

it('L11 AC 8: includes a text-only recall hit from the reader in the actual provider request', async () => {
  const t = await desktop();
  const { agent, conversationId } = await t.chat();
  const content = 'The western archipelago lies beyond Ithaca.';
  await t.client.memory.create({
    scope: 'agent',
    agentId: agent.id,
    title: 'Ithaca',
    content,
    kind: 'fact',
  });
  await t.load([turn([{ text: 'Noted.' }])]);
  const { value } = await t.client.sessions.send({
    conversationId,
    text: 'Ithaca',
    uploadIds: [],
    delivery: 'queue',
  });
  await t.waitForRun(value.runId);
  expect(JSON.stringify((await t.calls())[0]?.['prompt'])).toContain(content);
});
