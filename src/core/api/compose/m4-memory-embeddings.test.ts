import { expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { table } from '../../memory';
import { ask, call, done } from './m4-proposal-fixture';
import { desktopFixture, POLL, turn, type Desktop } from './m4-fixture';

const model = 'text-embedding-3-small';
const embedding = {
  dimensions: 1536,
  recallFloor: 0.35,
  vectorOnlyFloor: 0.5,
  queryPrefix: 'query: ',
  documentPrefix: 'passage: ',
};

async function activate(t: Desktop) {
  const { providers, memory } = t.client;
  const cloud = (await providers.list({})).find((row) => row.brand === 'openai')!;
  const catalogueKey = 'openai/' + model;
  await providers.setModelOverride({ catalogueKey, patch: { embedding } });
  await providers.setPriceOverride({
    catalogueKey,
    rule: { currency: 'USD', base: { input: 1_000_000, output: 0 } },
  });
  const { value: credential } = await providers.addCredential({
    connectionId: cloud.id,
    kind: 'api-key',
    label: 'Loopback',
    secretFormId: await t.providerForm(),
  });
  expect((await providers.test({ credentialId: credential.id })).value.ok).toBe(true);
  await providers.syncModels({ connectionId: cloud.id });
  await providers.setModelEnabled({ modelId: cloud.id + ':' + model, enabled: true });
  const { value } = await memory.setEmbeddingModel({
    kind: 'provider',
    providerId: cloud.id,
    model,
  });
  await expect
    .poll(async () => (await memory.embeddingStatus({})).active?.id, POLL)
    .toBe(value!.id);
  return table('memory', value!.id);
}

async function remember(t: Desktop, conversationId: string, content: string) {
  const args = { kind: 'fact', title: 'Voyage', content };
  await ask(t, conversationId, [turn([call('remember', args)]), done]);
}

it(
  'L11 §4.2: a first clean remember pays only for indexing until a same-kind candidate exists',
  { timeout: 60_000 },
  async () => {
    const sent: string[] = [];
    const t = await desktopFixture(() =>
      startFakeProviderServer([
        (req) => {
          if (req.path === '/v1/models')
            return {
              status: 200,
              json: {
                object: 'list',
                data: [{ id: model, object: 'model', created: 0, owned_by: 'fake' }],
              },
            };
          if (req.path !== '/v1/embeddings') return;
          const { input } = JSON.parse(req.body) as { input: string[] };
          sent.push(...input);
          const data = input.map((_, index) => ({
            index,
            embedding: Array<number>(embedding.dimensions).fill(1),
          }));
          return {
            status: 200,
            json: { data, usage: { prompt_tokens: input.length, total_tokens: input.length } },
          };
        },
        ...defaultRoutes,
      ]),
    )();
    const { agent, conversationId } = await t.chat('Navigator', 'auto-edit');
    const other = await t.chat('Pilot');
    const note = { title: 'Ithaca', content: 'Take the west passage.', scope: 'agent' } as const;
    await t.client.memory.create({ ...note, agentId: other.agent.id, kind: 'fact' });
    // The unrelated preference is already in the prefix, so automatic recall needs no query.
    await t.client.memory.create({ ...note, agentId: agent.id, kind: 'preference', pinned: true });
    const index = await activate(t);
    const seen = sent.length;
    const usage = () =>
      t.db
        .prepare(
          "SELECT status, input_tokens, cost_micro FROM usage_events WHERE purpose='embedding' ORDER BY rowid",
        )
        .all();
    const billed = usage().length;
    const original = 'Cross on Friday.';
    await remember(t, conversationId, original);
    await expect
      .poll(() => t.db.prepare(`SELECT count(*) FROM ${index}`).pluck().get(), POLL)
      .toBe(3);
    expect(sent.slice(seen)).toEqual(['passage: Voyage\n' + original]);
    expect(usage().slice(billed)).toEqual([{ status: 'ok', input_tokens: 1, cost_micro: 1 }]);
    const facts = () => t.client.memory.list({ agentId: agent.id, kind: 'fact' });
    const [saved] = (await facts()).items;
    expect(saved).toMatchObject({ content: original, source: 'agent' });
    const next = 'Cross on Saturday.';
    await remember(t, conversationId, next);
    expect(sent.filter((text) => text === 'query: Voyage\n' + next)).toHaveLength(1);
    expect((await facts()).items).toMatchObject([{ id: saved!.id, content: next }]);
    expect((await t.client.memory.get({ id: saved!.id })).revisions).toMatchObject([
      { content: original, changedBy: 'agent' },
    ]);
  },
);
