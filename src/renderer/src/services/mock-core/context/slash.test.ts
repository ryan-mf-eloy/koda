import { expect, it } from 'vitest';
import { createMockCore, fixtureId } from '..';
it('L07 AC 20: offers compact for native runtimes and remember for both', async () => {
  const core = createMockCore({ params: new URLSearchParams('live=off') });
  const conversationId = fixtureId('cnv', 'dm-nova');
  const model = core.state.providers.models[0]!;
  core.state.conversation(conversationId).modelId = model.id;
  model.profile.runtime = 'native';
  const list = async () =>
    (await core.client.chat.slashCommands({ conversationId })).map((c) => c.id);
  expect(await list()).toEqual([
    'clear',
    'compact',
    'remember',
    'model',
    'fork',
    'plan',
    'export',
    'help',
  ]);
  model.profile.runtime = 'claude-cli';
  expect(await list()).toEqual(['clear', 'remember', 'model', 'fork', 'plan', 'export', 'help']);
  expect(await core.client.context.usage({ conversationId })).toMatchObject({
    source: 'unknown',
    managedBy: 'claude-cli',
    usedTokens: null,
    categories: [],
    canCompact: false,
  });
  await expect(core.client.context.compact({ conversationId })).rejects.toMatchObject({
    code: 'context.unsupported_by_runtime',
  });
  core.dispose();
});
