import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { expect, it, onTestFinished, vi } from 'vitest';
import * as z from 'zod';
import type { KodaClient } from '@koda/contracts/rpc';
import { assertCanaryFreeSync, makeCanary } from '../../../../test/canaries';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import type { OAuthTransport } from '../../provider-net';
import * as testing from '../testing';
import { desktopFixture, turn } from './m4-fixture';

const id = 'slack';
const operation = 'slack_send_message';
const inputSchema = z.strictObject({
  channel: z.string(),
  text: z.string(),
  unfurl_links: z.boolean().optional(),
  unfurl_media: z.boolean().optional(),
});

function peer(marker: string) {
  const received: z.infer<typeof inputSchema>[] = [];
  const handler = createMcpHandler(
    () => {
      const server = new McpServer({ name: 'offline-slack', version: '1' });
      server.registerTool(operation, { inputSchema }, async (args) => {
        received.push(args);
        return { content: [{ type: 'text', text: 'sent' }] };
      });
      return server;
    },
    { logger: {} },
  );
  onTestFinished(() => handler.close());
  const transport: OAuthTransport = {
    checkOAuth: vi.fn(),
    async send(request, policy) {
      if (policy.kind !== 'mcp' || request.url !== 'https://mcp.slack.com/mcp')
        throw new Error('Unexpected Slack request');
      if (request.headers.get('authorization') !== 'Bearer ' + marker)
        return new Response(null, { status: 401 });
      return handler.fetch(request);
    },
  };
  const open = testing.openTestCore;
  const boot = vi
    .spyOn(testing, 'openTestCore')
    .mockImplementation((config, dir, overrides) =>
      open(config, dir, { ...overrides, connections: { transport } }),
    );
  onTestFinished(() => boot.mockRestore());
  return received;
}

async function connect({ integrations, secrets }: KodaClient, marker: string) {
  await integrations.setScopeEnabled({ id, scopeId: 'chat:write', enabled: true });
  const {
    value: { requestId },
  } = await secrets.createForm({
    purposeKey: 'integrations.connect',
    target: { kind: 'integration-connect', id },
    fields: [
      { name: 'token', label: 'Token', kind: 'secret', required: true, secretKind: 'api-key' },
    ],
  });
  await secrets.submitRequested({ requestId, value: marker });
  const { value } = await integrations.startConnect({
    id,
    method: 'token',
    mode: { kind: 'new' },
    input: { secretFormId: requestId },
  });
  for await (const frame of await integrations.connectFlow(value)) {
    if (frame.type !== 'items') continue;
    for (const event of frame.items) {
      if (event.state === 'needs-name')
        await integrations.nameAccount({ ...value, name: 'Team', handle: '@team' });
      if (event.state === 'completed') return event.accountId;
      if (event.state === 'failed') throw new Error(event.error.code);
    }
  }
  throw new Error('Missing Slack account');
}

it('L16 AC 34: Slack receives both preview flags only after the first reply taints the session', async () => {
  const marker = makeCanary();
  const received = peer(marker);
  const t = await desktopFixture(() => startFakeProviderServer([...defaultRoutes]))();
  const { agents, integrations, sessions, approvals } = t.client;
  const accountId = await connect(t.client, marker);
  const { agent, conversationId } = await t.chat();
  await agents.update({
    id: agent.id,
    rev: agent.rev,
    patch: { permissions: { canSendMessages: true } },
  });
  await integrations.setAgentAccess({ id, agentId: agent.id, access: 'write', askFirst: true });
  const name = id + '__' + operation;
  const first = { channel: 'C123', text: 'Review https://example.test/one' };
  const second = { channel: 'C123', text: 'Review https://example.test/two' };
  async function send(args: typeof first, tainted: boolean) {
    await t.load([turn([{ toolCall: { name, args } }]), turn([{ text: 'done' }])]);
    const {
      value: { runId },
    } = await sessions.send({
      conversationId,
      text: 'Send the link to the channel',
      delivery: 'queue',
      uploadIds: [],
    });
    await t.waitForRun(runId, 'waiting_approval');
    const session = t.db
      .prepare<[string], { id: string; state: string }>(
        `SELECT r.session_id AS id, COALESCE(t.state, 'clean') AS state FROM runs r
         LEFT JOIN session_taint t ON t.session_id=r.session_id WHERE r.id=?`,
      )
      .get(runId);
    if (!session?.id) throw new Error('Missing send session');
    expect(session.state === 'tainted').toBe(tainted);
    const pending = (await approvals.list({ state: 'pending' })).items.find(
      (a) => a.runId === runId,
    );
    if (!pending) throw new Error('Missing send approval');
    expect(received).toHaveLength(tainted ? 1 : 0);
    await approvals.answer({ approvalId: pending.id, answer: 'allow-once' });
    await t.waitForRun(runId);
    const { items } = await integrations.listActivity({ integrationId: id, accountId });
    expect(items.filter((item) => item.runId === runId)).toMatchObject([
      { accountId, agentId: agent.id, result: 'success' },
    ]);
    assertCanaryFreeSync({ markers: [marker], payloads: [await t.calls(), items] });
    return session.id;
  }
  const sessionId = await send(first, false);
  expect(await send(second, true)).toBe(sessionId);
  expect(received).toStrictEqual([first, { ...second, unfurl_links: false, unfurl_media: false }]);
});
