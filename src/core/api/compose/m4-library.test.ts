import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture } from './m4-fixture';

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
