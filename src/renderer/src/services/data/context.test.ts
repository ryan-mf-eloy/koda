import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { commandEntity } from '../procedures';
import { createHarness, delayReplies, fixtureId, installCrypto, wrapClient } from './test-harness';
installCrypto();
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const agentId = fixtureId('agt', 'nova'),
  conversationId = fixtureId('cnv', 'dm-nova');
it('L30 AC 25: updates two windows without replacing a detailed memory with a write response', async () => {
  const first = createHarness();
  const second = createHarness({ core: first.core, client: (core) => core.connect() });
  await vi.advanceTimersByTimeAsync(0);
  const row = await first.core.client.memory.create({
    scope: 'agent',
    agentId,
    title: 'Title',
    kind: 'fact',
    content: 'old',
  });
  const id = row.value.id;
  const { cache } = first.layer;
  cache.subscribe('memory.get', { id }, () => {});
  second.layer.cache.subscribe('memory.get', { id }, () => {});
  await vi.advanceTimersByTimeAsync(100);
  await first.layer.runCommand('memory.update', { id, patch: { content: 'new' } });
  expect(cache.entry('memory.get', { id }).data).toHaveProperty('revisions');
  await vi.advanceTimersByTimeAsync(200);
  for (const h of [first, second]) {
    expect(h.layer.cache.entry('memory.get', { id }).data).toMatchObject({
      content: 'new',
      revisions: [{ content: 'old' }],
    });
    h.layer.dispose();
  }
  first.core.dispose();
});
it('coalesces context and knowledge progress for 500 ms per resource, leaving other reads responsive', async () => {
  const h = createHarness();
  await vi.advanceTimersByTimeAsync(0);
  const query = { conversationId };
  h.layer.cache.subscribe('context.usage', query, () => {});
  h.layer.cache.subscribe('knowledge.list', { agentId }, () => {});
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 4; i++) {
    h.core.kernel.change('conversations', conversationId);
    h.core.kernel.change('knowledge', agentId);
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(h.callsTo('context.usage')).toHaveLength(1);
  expect(h.callsTo('knowledge.list')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(200);
  expect(h.callsTo('context.usage')).toHaveLength(2);
  expect(h.callsTo('knowledge.list')).toHaveLength(2);
  h.layer.dispose();
  h.core.dispose();
});
it('serializes writes to one record while allowing independent uploads to progress', () => {
  const query = { id: fixtureId('mem', 'one') };
  expect(commandEntity('memory.update', query)).toBe(
    commandEntity('memory.restoreRevision', query),
  );
  const profile = commandEntity('profile.update', {});
  expect(commandEntity('profile.setAvatar', { uploadId: 'a' })).toBe(profile);
  expect(commandEntity('profile.clearAvatar', {})).toBe(profile);
  expect(commandEntity('uploads.append', { uploadId: 'a' })).not.toBe(
    commandEntity('uploads.append', { uploadId: 'b' }),
  );
});

it('L30 AC 6: a stale in-flight context response cannot swallow a newer invalidation', async () => {
  const h = createHarness({
    client: (core) =>
      wrapClient(core.client, (path, call) =>
        path === 'context.usage'
          ? async (input) => {
              const value = await call(input);
              await new Promise((resolve) => setTimeout(resolve, 175));
              return value;
            }
          : call,
      ),
  });
  await vi.advanceTimersByTimeAsync(0);
  h.layer.cache.subscribe('context.usage', { conversationId }, () => {});
  await vi.advanceTimersByTimeAsync(25);
  h.core.kernel.change('conversations', conversationId);
  await vi.advanceTimersByTimeAsync(800);
  expect(h.callsTo('context.usage')).toHaveLength(2);
  h.layer.dispose();
  h.core.dispose();
});

it('L26 §5.3: a late profile reply cannot erase a newer change from another window', async () => {
  const h = createHarness({ client: ({ client }) => delayReplies(client, ['profile.get'], 175) });
  const remote = h.core.connect();
  await vi.advanceTimersByTimeAsync(0);
  const { cache } = h.layer;
  cache.subscribe('profile.get', {}, () => {});
  await remote.profile.update({ name: 'Initial edit' });
  await vi.advanceTimersByTimeAsync(100);
  expect(h.callsTo('profile.get')).toHaveLength(1);
  await remote.profile.update({ name: 'Final edit' });
  await vi.advanceTimersByTimeAsync(500);
  expect(cache.entry('profile.get', {}).data).toMatchObject({ name: 'Final edit' });
  h.layer.dispose();
  h.core.dispose();
});

it('L30 AC 6 and L15 AC 4: an in-flight server detail cannot discard a change from another window', async ({
  onTestFinished,
}) => {
  const h = createHarness({ client: ({ client }) => delayReplies(client, ['mcp.getServer'], 175) });
  onTestFinished(() => {
    h.layer.dispose();
    h.core.dispose();
  });
  const remote = h.core.connect().mcp;
  await vi.advanceTimersByTimeAsync(0);
  const {
    value: { id, configHash },
  } = await remote.createServer({
    name: 'coastal',
    transport: 'stdio',
    scope: { kind: 'workspace' },
    launch: { kind: 'binary', command: 'atlas' },
    cwd: '/atlas',
  });
  await vi.advanceTimersByTimeAsync(100);
  const { cache } = h.layer;
  cache.subscribe('mcp.getServer', { id }, () => {});
  await vi.advanceTimersByTimeAsync(25);
  expect(h.callsTo('mcp.getServer')).toHaveLength(1);
  const { value: changed } = await remote.updateServer({ id, patch: { cwd: null } });
  expect(changed.configHash).not.toBe(configHash);
  await vi.advanceTimersByTimeAsync(500);
  const cached = cache.entry('mcp.getServer', { id });
  expect(cached.snapshot.data).toMatchObject({ configHash: changed.configHash });
  expect(h.callsTo('mcp.getServer')).toHaveLength(2);
  const confirmed = await remote.getServer({ id });
  expect(confirmed.config.cwd).toBeUndefined();
  expect(cached.snapshot.data).toEqual(confirmed);
});
