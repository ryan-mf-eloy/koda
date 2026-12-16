import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeRoute,
} from '../../../../test/fake-provider-http';
import { anthropicSearchReply, searchFrames } from '../../../../test/fixtures/anthropic-search';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { tempDir } from '../../kernel/testing';
import { o200kCount } from '../../context';
import { prefixCache } from '../../../../test/fixtures/anthropic-prefix';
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
async function open(supported = true, route?: FakeRoute) {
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
    ...(route ? [route] : []),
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
  async function send(search = false) {
    const before = server.requests.length;
    if (!route)
      server.script('POST', '/v1/messages', search ? anthropicSearchReply() : reply([], 0));
    const { runId } = (
      await client.sessions.send({
        conversationId: dm.id,
        text: 'Find a paper',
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
  return { db, send, client, agent, useFallback };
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

it('L07 AC 25: actual cache prefixes supply at least 70% of each later input and match the ledger', async () => {
  const { calls, route } = prefixCache(o200kCount);
  const { db, send } = await open(true, route);
  const { runId } = await send();
  expect(calls).toHaveLength(3);
  expect(calls[0]?.read).toBe(0);
  const ledger = db
    .prepare(
      `select cache_read_tokens as read,
    input_tokens + cache_read_tokens + cache_write_5m_tokens + cache_write_1h_tokens as total
    from usage_events where run_id=? and purpose='chat' order by rowid`,
    )
    .all(runId);
  expect(ledger).toEqual(calls);
  for (const call of calls.slice(1)) expect(call.read / call.total).toBeGreaterThanOrEqual(0.7);
  if (process.env['KODA_CONTEXT_PERF'] === '1') console.warn('L07 prefix reuse', calls);
});
