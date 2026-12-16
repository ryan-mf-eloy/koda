import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fixtureGit } from '../../../../test/fixtures/git';
import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture, turn, POLL } from './m4-fixture';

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

it('L13 §5.2: reads only the granted repository commit through the Core process registry', async () => {
  const t = await desktop();
  const { agent } = await t.chat();
  const root = join(t.home, 'reference');
  await mkdir(root);
  const git = await fixtureGit(root);
  await git('init', '-b', 'main');
  const path = join(root, 'notes.md');
  await writeFile(path, 'Arcturus is a bright star.');
  await git('add', '--', 'notes.md');
  await git(
    '-c',
    'user.name=Reference',
    '-c',
    'user.email=reference@example.test',
    'commit',
    '-m',
    'First',
  );
  await writeFile(path, 'Do not import an uncommitted note.');
  const grant = await t.grant(root, 'directory');
  const {
    value: { id },
  } = await t.client.knowledge.addRepo({ agentId: agent.id, source: { grant }, ref: 'main' });
  await expect
    .poll(async () => {
      t.clock.advance(0);
      const item = await t.client.knowledge.get({ id });
      return ['indexed', 'failed'].includes(item.status) ? item.status : undefined;
    }, POLL)
    .toBeDefined();
  expect(await t.client.knowledge.get({ id })).toMatchObject({ status: 'indexed' });
  const key = t.db.prepare('SELECT id FROM knowledge_chunks WHERE item_id=?').pluck().get(id);
  const { text } = await t.client.knowledge.chunk({ itemId: id, chunk: Number(key) });
  expect(text).toContain('Arcturus');
  expect(text).not.toContain('uncommitted');
});
