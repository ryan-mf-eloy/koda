import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import {
  anthropicSearchReply,
  searchFrames,
  compactionAttempts,
} from '../../../../test/fixtures/anthropic-search';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { tempDir } from '../../kernel/testing';
import {
  createInProcessClient,
  fakeHostBridge,
  fakeOsUser,
  openTestCore,
  testKeyWrapper,
} from '../testing';

const { slug, id, site, reply } = searchFrames;
const fallback = 'claude-sonnet-4-6';
interface RequestBody {
  stream?: boolean;
  model?: string;
  tools?: { name: string }[];
  messages?: unknown[];
}
async function open(supported = true) {
  const server = await startFakeProviderServer([
    (r) =>
      r.method === 'GET' && r.path.split('?')[0] === '/v1/models'
        ? {
            status: 200,
            json: {
              data: [slug, fallback].map((id) => ({
                id,
                capabilities: { server_tools: { web_search: { supported } } },
              })),
              has_more: false,
            },
          }
        : undefined,
    ...defaultRoutes,
  ]);
  const home = tempDir('search-home-');
  const t = openTestCore({}, undefined, {
    ports: {
      network: { testProviderBase: server.url },
      osUser: fakeOsUser({ homeDir: home.path }),
      hostBridge: fakeHostBridge({ 'vault.anchorRead': () => ({ unsupported: true }) }),
      keyWrapper: testKeyWrapper(),
    },
  });
  onTestFinished(async () => {
    t.close();
    home.cleanup();
    await server.close();
  });
  const client = createInProcessClient(t.core);
  await client.vault.setup({ method: 'passphrase', passphrase: t.passphrase });
  const conn = (await client.providers.list({})).find((p) => p.brand === 'anthropic');
  if (!conn) throw new Error('missing catalogue connection');
  const request = (
    await client.secrets.createForm({
      purposeKey: 'providers.add.title',
      fields: [
        { name: 'key', label: 'Key', kind: 'secret', required: true, secretKind: 'api-key' },
      ],
      target: { kind: 'provider-credential' },
    })
  ).value.requestId;
  await client.secrets.submitRequested({ requestId: request, value: randomUUID() });
  const cred = (
    await client.providers.addCredential({
      connectionId: conn.id,
      kind: 'api-key',
      label: 'Loopback',
      secretFormId: request,
    })
  ).value;
  expect((await client.providers.test({ credentialId: cred.id })).value.ok).toBe(true);
  await client.providers.syncModels({ connectionId: conn.id });
  await client.settings.set({ key: 'providers.maxRetries', value: 0 });
  const modelId = conn.id + ':' + slug;
  const fallbackModelId = conn.id + ':' + fallback;
  const agent = (await client.agents.create({ form: tableForm(conn.id, { modelId }) })).value;
  const dm = (await client.conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
  const db = t.core.db.conn;
  async function send(search = false, text = 'Find a paper') {
    const before = server.requests.length;
    server.script('POST', '/v1/messages', search ? anthropicSearchReply() : reply([], 0));
    const { runId } = (
      await client.sessions.send({
        conversationId: dm.id,
        text,
        uploadIds: [],
        delivery: 'queue',
      })
    ).value;
    t.clock.advance(0);
    const status = () => db.prepare('select status from runs where id=?').pluck().get(runId);
    await expect.poll(status).toBe('completed');
    const body = server.requests
      .slice(before)
      .filter((r) => r.path === '/v1/messages')
      .map((r) => JSON.parse(r.body) as RequestBody)
      .findLast((body) => body.stream);
    if (!body) throw new Error('Missing streamed model request');
    return { runId, body };
  }
  async function useFallback() {
    await client.providers.setModelEnabled({ modelId: fallbackModelId, enabled: true });
    await client.agents.update({
      id: agent.id,
      rev: agent.rev,
      patch: { fallbackModelId, fallbackAllowCrossing: true },
    });
    server.script('POST', '/v1/messages', {
      status: 402,
      json: { error: { message: 'Insufficient credits' } },
    });
  }
  function window(id: string, limit = 16384) {
    t.core.db.write(({ conn }) => {
      conn
        .prepare(
          "update models set profile_json=json_set(profile_json,'$.contextWindow',?,'$.maxInput',?) where id=?",
        )
        .run(limit, limit, id);
    });
  }
  return {
    db,
    send,
    client,
    agent,
    useFallback,
    server,
    dm,
    fallbackModelId,
    providerConnectionId: conn.id,
    window,
  };
}
it('L08 §5.10: one admitted provider search reaches audit, provenance, ledger and same-model replay once', async () => {
  const { db, send } = await open();
  const { runId, body } = await send(true);
  expect(body.tools?.find((t) => t.name === 'web_search')).toMatchObject({
    type: 'web_search_20250305',
    max_uses: 16,
  });
  const calls = () =>
    db
      .prepare('select provider_call_id,tool_name,args_json,result_preview,status from tool_calls')
      .all();
  expect(calls()).toMatchObject([
    {
      provider_call_id: id,
      tool_name: 'web_search',
      args_json: expect.stringContaining('tides'),
      result_preview: expect.stringContaining('Paper'),
      status: 'done',
    },
  ]);
  expect(
    db.prepare('select decision,tool_name from guardrail_decisions where run_id=?').all(runId),
  ).toEqual([{ decision: 'allow', tool_name: 'web_search' }]);
  expect(db.prepare('select state from session_taint').pluck().all()).toEqual(['tainted']);
  expect(db.prepare('select root_run_id,source,url from run_urls').all()).toEqual([
    { root_run_id: runId, source: 'search', url: site },
  ]);
  expect(
    db
      .prepare(
        "select input_tokens,output_tokens,cost_micro,tool_fees_json from usage_events where run_id=? and purpose='chat'",
      )
      .all(runId),
  ).toEqual([
    {
      input_tokens: 37,
      output_tokens: 8,
      cost_micro: 37 * 4 + 8 * 20 + 10000,
      tool_fees_json: JSON.stringify({ web_search: 1 }),
    },
  ]);
  const answer = db
    .prepare("select text,blocks from messages where run_id=? and author_kind='agent'")
    .all(runId);
  expect(JSON.stringify(answer)).toContain('New finding.');
  expect(JSON.stringify(answer)).toContain(site);
  expect(JSON.stringify([...answer, ...calls()])).not.toContain('opaque-');
  const next = await send();
  const history = JSON.stringify(next.body.messages);
  expect(history).toContain('source=\\"web_search');
  expect(history).toContain('Paper');
  expect(history).not.toContain('tides');
  expect(history).not.toContain(id);
  expect(history).not.toContain('opaque-');
  expect(calls()).toHaveLength(1);
  expect(
    db
      .prepare(
        "select sum(json_extract(tool_fees_json,'$.web_search')) from usage_events where purpose='chat'",
      )
      .pluck()
      .get(),
  ).toBe(1);
});
it('L04 §5.9: a fallback cannot inherit another model’s search evidence', async () => {
  const { send, useFallback, db } = await open();
  await send(true);
  await useFallback();
  const { body } = await send();
  expect(body.model).toBe(fallback);
  const history = JSON.stringify(body.messages);
  expect(history).toContain('New finding.');
  expect(history).not.toContain('source=\\"web_search');
  expect(history).not.toContain('yesterday');
  expect(history).not.toContain('tides');
  expect(history).not.toContain(id);
  expect(db.prepare('select count(*) from tool_calls').pluck().get()).toBe(1);
});
it('L07 AC 27: compaction after switching models keeps native search receipts out of every summary attempt', async () => {
  const h = await open();
  await h.send(true);
  await h.send(false, ' pear'.repeat(4000));
  await h.client.providers.setModelEnabled({ modelId: h.fallbackModelId, enabled: true });
  await h.client.conversations.switchModel({
    id: h.dm.id,
    modelId: h.fallbackModelId,
    providerConnectionId: h.providerConnectionId,
  });
  h.window(h.fallbackModelId);
  const start = h.server.requests.length;
  h.server.script('POST', '/v1/messages', ...compactionAttempts(fallback));
  const { value } = await h.client.context.compact({ conversationId: h.dm.id });
  await expect
    .poll(() =>
      h.db.prepare('select status from compactions where id=?').pluck().get(value.compactionId),
    )
    .not.toBe('running');
  const summaries = h.server.requests
    .slice(start)
    .filter((r) => r.path === '/v1/messages')
    .map((r) => JSON.parse(r.body) as RequestBody)
    .filter((b) => !b.stream);
  expect(summaries.length).toBeGreaterThanOrEqual(4);
  expect(summaries.every((s) => s.model === fallback)).toBe(true);
  const text = JSON.stringify(summaries.map((s) => s.messages));
  expect(text).toContain('New finding.');
  expect(text.includes('yesterday')).toBe(false);
  expect(text.includes('tides')).toBe(false);
  expect(
    h.db.prepare('select status,tainted from compactions where id=?').get(value.compactionId),
  ).toMatchObject({ status: 'applied', tainted: 1 });
});

it.each(['ask', 'disabled'])(
  'L09 §5.2: %s withholds native search at the HTTP boundary',
  async (mode) => {
    const { client, agent, send, db } = await open(mode !== 'disabled');
    if (mode === 'ask')
      await client.guardrails.createRule({
        rule: {
          agentId: agent.id,
          effect: 'ask',
          matcher: { kind: 'tool' },
          toolName: 'web_search',
        },
      });
    const { body } = await send();
    expect(body.tools?.length).toBeGreaterThan(0);
    expect(body.tools?.map((t) => t.name)).not.toContain('web_search');
    expect(db.prepare('select count(*) from tool_calls').pluck().get()).toBe(0);
  },
);
