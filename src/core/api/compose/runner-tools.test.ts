import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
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

let t: ReturnType<typeof openTestCore> | undefined;
let home: ReturnType<typeof tempDir> | undefined;
afterEach(() => {
  t?.close();
  home?.cleanup();
  t = undefined;
  home = undefined;
});

function form(model: { providerId: string; modelId: string }, mode: PermissionMode): CreationForm {
  return {
    templateId: null,
    name: 'Rune',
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

export interface Harness {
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
}

async function open(script: FakeScriptInput, mode: PermissionMode = 'ask'): Promise<Harness> {
  home = tempDir('koda-runner-tools-home-');
  const opened = openTestCore({}, undefined, {
    ports: {
      hostBridge: fakeHostBridge({ 'vault.anchorRead': () => ({ unsupported: true }) }),
      keyWrapper: testKeyWrapper(),
      osUser: fakeOsUser({ homeDir: home.path }),
      network: { testProviderBase: server.url },
    },
  });
  t = opened;
  const client = createInProcessClient(opened.core);
  await client.vault.setup({ method: 'passphrase', passphrase: PASS });
  const model = await connectFakeOllama(client, server.url);
  await client.test.fakeModel.load({ connectionId: model.providerId, script });
  const agent = (await client.agents.create({ form: form(model, mode) })).value;
  const dm = (await client.conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
  const core = opened.core;
  const outputDir = core.db.conn
    .prepare('select output_dir from agents where id = ?')
    .pluck()
    .get(agent.id) as string;
  return {
    client,
    core,
    clock: opened.clock,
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
      core.db.conn.prepare('select status from runs where id = ?').pluck().get(runId) as
        string | undefined,
    async pending() {
      const page = await client.approvals.list({ state: 'pending' });
      return page.items.map((a) => ({ id: a.id, kind: a.kind, runId: a.runId ?? null }));
    },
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
