import { expect, it, onTestFinished, vi } from 'vitest';
import { makeCanary } from '../../../../test/canaries';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import type { OAuthTransport } from '../../provider-net';
import * as testing from '../testing';
import { desktopFixture, turn } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));
const id = 'github';
const name = 'github__merge_pull_request';

async function accounts() {
  const identities = ['west', 'east'];
  const tokens = identities.map(() => makeCanary());
  const writes: string[] = [];
  const transport: OAuthTransport = {
    checkOAuth: vi.fn(),
    async send(request) {
      const index = tokens.findIndex(
        (token) => request.headers.get('authorization') === 'Bearer ' + token,
      );
      const login = identities[index];
      if (!login) return new Response(null, { status: 401 });
      const path = new URL(request.url).pathname;
      if (path === '/user' && request.method === 'GET')
        return Response.json({ id: index + 1, login });
      if (path === '/repos/team/atlas/pulls/12/merge' && request.method === 'PUT') {
        writes.push(login);
        return Response.json({ merged: true, sha: 'b'.repeat(40) }, { status: 201 });
      }
      return new Response(null, { status: 404 });
    },
  };
  const open = testing.openTestCore;
  const boot = vi
    .spyOn(testing, 'openTestCore')
    .mockImplementation((config, dir, overrides) =>
      open(config, dir, { ...overrides, connections: { transport } }),
    );
  onTestFinished(() => boot.mockRestore());
  const t = await desktop();
  const { integrations: api, secrets } = t.client;
  async function connect(index: number) {
    const {
      value: { requestId },
    } = await secrets.createForm({
      purposeKey: 'integrations.connect',
      target: { kind: 'integration-connect', id },
      fields: [
        { name: 'token', label: 'Token', kind: 'secret', required: true, secretKind: 'api-key' },
      ],
    });
    await secrets.submitRequested({ requestId, value: tokens[index]! });
    const { value } = await api.startConnect({
      id,
      method: 'token',
      mode: index ? { kind: 'add' } : { kind: 'new' },
      input: { secretFormId: requestId },
    });
    for await (const frame of await api.connectFlow(value)) {
      if (frame.type !== 'items') continue;
      for (const event of frame.items) {
        if (event.state === 'completed') return event.accountId;
        if (event.state === 'failed') throw new Error(event.error.code);
      }
    }
    throw new Error('Missing account');
  }
  const west = await connect(0),
    east = await connect(1);
  const { agent, conversationId } = await t.chat();
  await t.client.guardrails.setAllowUnsandboxed({ value: true, acknowledge: true });
  await t.client.agents.update({
    id: agent.id,
    rev: agent.rev,
    patch: { permissions: { mode: 'full-access', canSendMessages: true } },
  });
  await t.client.conversations.update({ id: conversationId, permissionMode: 'full-access' });
  await api.setScopeEnabled({ id, scopeId: 'pr:merge', enabled: true });
  await api.setAgentAccess({ id, agentId: agent.id, access: 'write', askFirst: true });
  await api.setAccountAgents({ id, accountId: east, agentIds: [agent.id] });
  return { t, west, east, conversationId, writes };
}

it.each(['changed', 'unchanged'] as const)(
  'L06 AC 68 / L16 AC 7: Retry with %s default GitHub account',
  async (change) => {
    const { t, west, east, conversationId, writes } = await accounts();
    const args = { owner: 'team', repo: 'atlas', pull_number: 12, sha: 'a'.repeat(40) };
    await t.load([turn([{ toolCall: { name, args } }]), turn([{ text: 'done' }])]);
    const {
      value: { runId },
    } = await t.client.sessions.send({
      conversationId,
      text: 'Merge the reviewed change',
      delivery: 'queue',
      uploadIds: [],
    });
    const { approvals, integrations } = t.client;
    const pending = async () =>
      (await approvals.list({ state: 'pending' })).items.find((a) => a.runId === runId);
    await t.waitForRun(runId, 'waiting_approval');
    const original = await pending();
    if (!original) throw new Error('Missing first approval');
    expect(
      t.db
        .prepare('select integration_account_id from tool_calls where run_id=?')
        .pluck()
        .get(runId),
    ).toBe(west);
    t.clock.advance(86_401_000);
    await t.waitForRun(runId, 'held');
    if (change === 'changed') {
      await integrations.setDefaultAccount({ id, accountId: east });
    }
    await approvals.retry({ approvalId: original.id });
    const fresh = await pending();
    if (!fresh || fresh.id === original.id) throw new Error('Missing retry approval');
    await approvals.answer({ approvalId: fresh.id, answer: 'allow-once' });
    await t.waitForRun(runId);
    if (change === 'changed') {
      expect(
        t.db
          .prepare('select error_code from tool_calls where run_id=? order by rowid desc limit 1')
          .pluck()
          .get(runId),
      ).toBe('mcp.tool_changed');
      expect(writes).toEqual([]);
    } else {
      expect(writes).toEqual(['west']);
    }
  },
);
