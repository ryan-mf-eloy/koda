import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { PermissionMode } from '@koda/contracts/entities/common';
import type { KodaClient } from '@koda/contracts/rpc';
import type { FakeScriptInput } from '../../../../test/fake-model';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
} from '../../../../test/fake-provider-http';
import { RUN_FIXTURES } from '../../../../test/fixtures/runs';
import { tempDir } from '../../kernel/testing';
import {
  connectFakeOllama,
  createInProcessClient,
  fakeHostBridge,
  fakeOsUser,
  openTestCore,
  testKeyWrapper,
} from '../testing';

/**
 * The tool path of the run driver on a composed Core (M3 exit gate): the Core's scripted player
 * (R125) answers the fake Ollama connection, the model calls a tool, L09 decides, A asks, the
 * answer runs the tool through L08's pipeline and the run completes.
 */

const PASS = 'runner tools pass phrase';

let server: FakeProviderServer;
beforeAll(async () => {
  server = await startFakeProviderServer([...defaultRoutes]);
});
afterAll(() => server.close());

/**
 * One composed Core for the whole file: the sandbox library is a process singleton, and a second
 * Core in the same process would find it bound to the first one's closed egress proxy. Each test
 * gets its own agent, conversation and script.
 */
let shared:
  | {
      t: ReturnType<typeof openTestCore>;
      home: ReturnType<typeof tempDir>;
      client: KodaClient;
      model: { providerId: string; modelId: string };
    }
  | undefined;
afterAll(() => {
  shared?.t.close();
  shared?.home.cleanup();
});

let agents = 0;
function form(model: { providerId: string; modelId: string }, mode: PermissionMode): CreationForm {
  agents += 1;
  return {
    templateId: null,
    name: `Rune ${agents.toString()}`,
    role: 'Engineer',
    description: '',
    mascot: { seed: 'rune', shape: 'circle', hue: 'moss', accessory: 'none' },
    providerId: model.providerId,
    modelId: model.modelId,
    effort: 'medium',
    instructions: 'You write small, well-tested changes.',
    tools: [],
    skills: [],
    disabledSkills: [],
    knowledge: [],
    permissions: {
      mode,
      canSendMessages: true,
      canSpendMoney: false,
      canDeleteFiles: true,
      canPublish: false,
      audience: 'only-me',
    },
  } as CreationForm;
}

interface Harness {
  client: KodaClient;
  core: ReturnType<typeof openTestCore>['core'];
  clock: ReturnType<typeof openTestCore>['clock'];
  dm: { id: string };
  agent: { id: string };
  model: { providerId: string; modelId: string };
  outputDir: string;
  send(text: string, delivery?: 'queue' | 'steer'): Promise<string>;
  status(runId: string): string | undefined;
  pending(): Promise<{ id: string; kind: string; runId: string | null }[]>;
  calls(): Promise<Record<string, unknown>[]>;
}

async function core() {
  if (shared) return shared;
  const home = tempDir('koda-runner-tools-home-');
  const t = openTestCore({}, undefined, {
    ports: {
      hostBridge: fakeHostBridge({ 'vault.anchorRead': () => ({ unsupported: true }) }),
      keyWrapper: testKeyWrapper(),
      osUser: fakeOsUser({ homeDir: home.path }),
      network: { testProviderBase: server.url },
    },
  });
  const client = createInProcessClient(t.core);
  await client.vault.setup({ method: 'passphrase', passphrase: PASS });
  const model = await connectFakeOllama(client, server.url);
  shared = { t, home, client, model };
  return shared;
}

async function open(script: FakeScriptInput, mode: PermissionMode = 'ask'): Promise<Harness> {
  const { t, client, model } = await core();
  await client.test.fakeModel.load({ connectionId: model.providerId, script });
  const agent = (await client.agents.create({ form: form(model, mode) })).value;
  const dm = (await client.conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
  const c = t.core;
  const outputDir = c.db.conn
    .prepare('select output_dir from agents where id = ?')
    .pluck()
    .get(agent.id) as string;
  return {
    client,
    core: c,
    clock: t.clock,
    dm,
    agent,
    model,
    outputDir,
    async send(text, delivery = 'queue') {
      const sent = await client.sessions.send({
        conversationId: dm.id,
        text,
        uploadIds: [],
        delivery,
      });
      return sent.value.runId;
    },
    status: (runId) =>
      c.db.conn.prepare('select status from runs where id = ?').pluck().get(runId) as
        string | undefined,
    async pending() {
      const page = await client.approvals.list({ state: 'pending' });
      return page.items
        .filter((a) => a.conversationId === dm.id)
        .map((a) => ({ id: a.id, kind: a.kind, runId: a.runId ?? null }));
    },
    calls: async () =>
      (await client.test.fakeModel.calls({ connectionId: model.providerId })).calls,
  };
}

const POLL = { timeout: 10_000 };

function agentText(h: Harness, runId: string): string {
  return (
    (h.core.db.conn
      .prepare(
        "select group_concat(text, '') from messages where run_id = ? and author_kind = 'agent'",
      )
      .pluck()
      .get(runId) as string | null) ?? ''
  );
}

describe('the tool path on a composed Core (M3 exit gate)', () => {
  it('L06 §5 exit gate: a write that needs approval waits; allow-once runs it and the run completes', async () => {
    const h = await open(RUN_FIXTURES.writeNeedsApproval, 'ask');
    const runId = await h.send('please write notes');
    await expect.poll(() => h.status(runId), POLL).toBe('waiting_approval');
    const [approval] = await h.pending();
    expect(approval).toMatchObject({ kind: 'tool', runId });
    const file = join(h.outputDir, 'notes.md');
    expect(existsSync(file)).toBe(false);
    if (!approval) return;
    await h.client.approvals.answer({ approvalId: approval.id, answer: 'allow-once' });
    await expect.poll(() => h.status(runId), POLL).toBe('completed');
    expect(readFileSync(file, 'utf8')).toBe('# Notes\n');
    expect(agentText(h, runId)).toContain('Done: notes.md is written.');
  });
});

describe('sandboxed shell in a scripted run (P2 item, L09 §5.10)', () => {
  it('a `shell` call of a run runs under the real sandbox with the run scope', async (ctx) => {
    const h = await open(RUN_FIXTURES.shellCall, 'ask');
    const runId = await h.send('say hi');
    await expect
      .poll(
        () =>
          ['waiting_approval', 'completed', 'failed'].includes(h.status(runId) ?? '')
            ? 'settled'
            : 'no',
        POLL,
      )
      .toBe('settled');
    const [approval] = await h.pending();
    if (approval)
      await h.client.approvals.answer({ approvalId: approval.id, answer: 'allow-once' });
    await expect.poll(() => h.status(runId), POLL).toBe('completed');
    const call = h.core.db.conn
      .prepare(
        "select status, error_code, result_preview from tool_calls where run_id = ? and tool_name = 'shell'",
      )
      .get(runId) as { status: string; error_code: string | null; result_preview: string | null };
    // Where bwrap/socat are missing or namespaces are restricted, execute is refused fail-closed.
    if (call.status === 'denied' || call.error_code === 'guardrail.denied') ctx.skip();
    expect(call.status).toBe('done');
    expect(call.result_preview).toContain('hi');
    expect(call.result_preview).toContain('[exit code: 0]');
  });
});

describe('egress approvals (L09 §5.11, AC 26 approval half)', () => {
  const blockedHost = 'blocked.koda.test';
  const curlScript = {
    turns: [
      {
        stream: [
          {
            toolCall: {
              name: 'shell',
              args: {
                command: `curl -s -m 10 -o /dev/null -w "%{http_code}" http://${blockedHost}/x; echo`,
              },
            },
          },
        ],
        usage: { input: 150, output: 12 },
      },
      {
        when: { toolResultFor: 'shell' },
        stream: [{ text: 'The host was blocked.' }],
        usage: { input: 190, output: 10 },
      },
    ],
  } satisfies FakeScriptInput;

  async function untilEgress(h: Harness, runId: string) {
    // The shell call itself asks first in `ask` mode.
    await expect.poll(() => h.status(runId), POLL).toBe('waiting_approval');
    const [tool] = await h.pending();
    if (tool?.kind === 'tool')
      await h.client.approvals.answer({ approvalId: tool.id, answer: 'allow-once' });
    // Settled: an egress approval is pending, or the run ended (no sandbox: execute refused).
    await expect
      .poll(
        async () =>
          (await h.pending()).some((a) => a.kind === 'egress') ||
          ['completed', 'failed'].includes(h.status(runId) ?? ''),
        { timeout: 20_000 },
      )
      .toBe(true);
    return (await h.pending()).find((a) => a.kind === 'egress');
  }

  it('L09 AC 26: a blocked host raises an egress approval; allow-once lets this run reach it', async (ctx) => {
    const h = await open(curlScript, 'ask');
    const runId = await h.send('fetch it');
    const approval = await untilEgress(h, runId);
    // No working sandbox (bwrap/socat missing, restricted namespaces): execute was refused.
    if (!approval) ctx.skip();
    if (!approval) return;
    expect(h.status(runId)).toBe('waiting_approval');
    const preview = h.core.db.conn
      .prepare("select result_preview from tool_calls where run_id = ? and tool_name = 'shell'")
      .pluck()
      .get(runId) as string;
    expect(preview).toContain(`[blocked hosts: ${blockedHost}]`);
    const full = await h.client.approvals.get({ approvalId: approval.id });
    expect(full.options).toEqual(expect.arrayContaining(['allow-once', 'always-allow', 'deny']));
    await h.client.approvals.answer({ approvalId: approval.id, answer: 'allow-once' });
    await expect.poll(() => h.status(runId), POLL).toBe('completed');
    const granted = h.core.db.conn
      .prepare("select answer from approvals where run_id = ? and kind = 'egress' and target = ?")
      .pluck()
      .get(runId, blockedHost);
    expect(granted).toBe('allow-once');
  });

  it('L09 §5.11: always-allow on an egress approval creates an agent host rule', async (ctx) => {
    const h = await open(curlScript, 'ask');
    const runId = await h.send('fetch it');
    const approval = await untilEgress(h, runId);
    if (!approval) ctx.skip();
    if (!approval) return;
    const answered = await h.client.approvals.answer({
      approvalId: approval.id,
      answer: 'always-allow',
    });
    expect(answered.value.ruleCreated).toBe(true);
    await expect.poll(() => h.status(runId), POLL).toBe('completed');
    const rules = await h.client.guardrails.rules({});
    expect(JSON.stringify(rules)).toContain(blockedHost);
  });
});
