import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture } from './m4-fixture';
const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
it('L07 §5.10: lists invocable skills of the live lead after built-ins without leaking bodies', async () => {
  const t = await desktop();
  const a = await t.chat();
  const b = await t.chat('Other');
  const menu = (conversationId: typeof a.conversationId) =>
    t.client.chat.slashCommands({ conversationId });
  const name = '7' + 'a'.repeat(47);
  const details = {
    title: 'Weekly plan',
    description: 'Review reports carefully. '.repeat(15),
    tools: [],
    files: [],
    instructions: 'Secret method.',
  };
  const own = (
    await t.client.skills.create({
      form: { ...details, name, scope: 'agent', agentId: a.agent.id },
    })
  ).value;
  const global = (
    await t.client.skills.create({ form: { ...details, name: 'my-report', scope: 'global' } })
  ).value;
  await t.client.skills.create({ form: { ...details, name: 'plan', scope: 'global' } });
  await t.client.skills.create({
    form: { ...details, name: 'needs-github', scope: 'global', tools: ['github'] },
  });
  const first = await menu(a.conversationId);
  expect(first.slice(0, 8).map((c) => c.name)).toEqual([
    '/clear',
    '/compact',
    '/remember',
    '/model',
    '/fork',
    '/plan',
    '/export',
    '/help',
  ]);
  expect(first[8]).toEqual({
    id: own.id,
    name: '/' + name,
    description: own.description.slice(0, 200),
  });
  expect(first.filter((c) => c.name === '/plan')).toHaveLength(1);
  expect(first.some((c) => c.name === '/needs-github')).toBe(false);
  expect(first.some((c) => c.id === global.id)).toBe(true);
  expect((await menu(b.conversationId)).some((c) => c.id === own.id)).toBe(false);
  await t.client.skills.setEnabled({ agentId: a.agent.id, skillId: global.id, enabled: false });
  expect((await menu(a.conversationId)).some((c) => c.id === global.id)).toBe(false);
  expect((await menu(b.conversationId)).some((c) => c.id === global.id)).toBe(true);
});
