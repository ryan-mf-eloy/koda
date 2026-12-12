import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
  type FakeReply,
  type FakeRoute,
} from '../fake-provider-http';
import { CORE_CLI, agentForm, startCore, textReply, toolCall, type RealCore } from './real-core';
import { connectFakeModel } from './seed';
import { REAL_CORE_LEG } from './transport';

/**
 * Headless scenarios S1, S3 and S14 of L28 §5.5 against a real `koda-core` test build over dev
 * attach, with the fake provider server as the model (S2 and S2a are in `m3-recovery`). Run steps
 * (requests that declare tools) take the scripted replies in order; other model calls get the
 * server's default answer.
 */

const POLL = { timeout: 20_000 };
const PASS = 'correct horse battery staple';

describe.skipIf(!REAL_CORE_LEG)('headless scenarios on a real koda-core (L28 §5.5)', () => {
  const replies: FakeReply[] = [];
  const scripted: FakeRoute = (r) =>
    r.method === 'POST' && r.path.endsWith('/chat/completions') && r.body.includes('"tools"')
      ? replies.shift()
      : undefined;
  let provider: FakeProviderServer;
  let root: string;
  let dataDir: string;
  const cores: RealCore[] = [];

  beforeAll(async () => {
    if (!existsSync(CORE_CLI)) throw new Error(`${CORE_CLI} missing: run pnpm test:contract:real`);
    provider = await startFakeProviderServer([scripted, ...defaultRoutes]);
  });
  afterAll(() => provider.close());
  afterEach(async () => {
    for (const core of cores.splice(0)) await core.stop();
    replies.length = 0;
    await rm(root, { recursive: true, force: true });
  });

  async function boot(mode: 'ask' | 'auto-edit' = 'ask') {
    root = await mkdtemp(join(tmpdir(), 'koda-scenario-'));
    dataDir = join(root, 'data');
    const home = join(root, 'home');
    await mkdir(dataDir);
    await mkdir(home);
    await writeFile(join(dataDir, '.koda-dev'), '');
    const core = await startCore({ dataDir, home }, provider);
    cores.push(core);
    await core.client.vault.setup({ method: 'passphrase', passphrase: PASS });
    const model = await connectFakeModel(core.client, provider.url);
    const agent = (await core.client.agents.create({ form: agentForm(model, mode) })).value;
    const dm = (await core.client.conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
    return { core, client: core.client, agentId: agent.id, conversationId: dm.id, home };
  }

  const send = async (client: KodaClient, conversationId: string, text: string) =>
    (
      await client.sessions.send({
        conversationId: conversationId as never,
        text,
        uploadIds: [],
        delivery: 'queue',
      })
    ).value.runId;

  const stateOf = async (client: KodaClient, runId: string) =>
    (await client.runs.get({ id: runId as never })).state;

  const readDb = <T>(fn: (db: Database.Database) => T): T => {
    const db = new Database(join(dataDir, 'koda.db'), { readonly: true });
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };

  it('S1: DM → write_file asks → allow once → reply; the ledger rows are purpose chat', async () => {
    const { client, conversationId } = await boot('ask');
    replies.push(
      toolCall('write_file', { path: 's1.md', content: '# S1\n' }),
      textReply(['Done: ', 's1.md ', 'is written.']),
    );
    const runId = await send(client, conversationId, 'write s1.md');
    await expect.poll(() => stateOf(client, runId), POLL).toBe('waiting_approval');
    const [approval] = (await client.approvals.list({ kind: 'tool' })).items;
    if (!approval) throw new Error('no approval');
    expect(approval).toMatchObject({ kind: 'tool', runId, toolName: 'write_file' });
    await client.approvals.answer({ approvalId: approval.id, answer: 'allow-once' });
    await expect.poll(() => stateOf(client, runId), POLL).toBe('completed');
    const messages = (await client.messages.list({ conversationId })).items;
    const reply = messages.filter((m) => m.author.kind === 'agent').at(-1);
    expect(JSON.stringify(reply)).toContain('Done: s1.md is written.');
    const outputDir = readDb(
      (db) => db.prepare('select output_dir from agents limit 1').pluck().get() as string,
    );
    expect(readFileSync(join(outputDir, 's1.md'), 'utf8')).toBe('# S1\n');
    const purposes = readDb(
      (db) =>
        db
          .prepare('select purpose from usage_events where run_id = ? order by at')
          .pluck()
          .all(runId) as string[],
    );
    expect(purposes).toEqual(['chat', 'chat']);
    // L06: a DM keeps its fixed title, so S1's title-generation row is not produced in a DM; the
    // title role call is covered on a composed Core (L06 AC 73) until channels land (M7).
  });

  it('S3: a client dropped mid-stream reconnects with `after` and rebuilds the same message', async () => {
    const { core, client, conversationId } = await boot('ask');
    let release!: () => void;
    const until = new Promise<void>((r) => (release = r));
    const parts = ['Alpha ', 'beta ', 'gamma ', 'delta.'];
    replies.push(textReply(parts, { chunks: 2, until }));
    const stream = await client.sessions.events({ conversationId });
    const runId = await send(client, conversationId, 'say four words');
    // Collect until a delta of the reply arrives, then drop the client (dev attach serves one).
    const text: string[] = [];
    let lastSeq: { sessionId: string; seq: number } | undefined;
    for await (const item of stream) {
      if (item.kind === 'event') lastSeq = { sessionId: item.sessionId, seq: item.seq };
      if (item.kind === 'delta' && item.channel === 'text') {
        text[item.offset] = item.text;
        break;
      }
    }
    core.drop();
    if (!lastSeq) throw new Error('no event before the first delta');
    // The reload: a new client resumes after the last event it had.
    const second = await core.connect();
    const resumed = await second.client.sessions.events({
      conversationId,
      after: lastSeq as never,
    });
    release();
    let completed = false;
    for await (const item of resumed) {
      if (item.kind === 'delta' && item.channel === 'text') text[item.offset] = item.text;
      if (item.kind === 'event' && item.type === 'message.completed') {
        completed = true;
        break;
      }
    }
    expect(completed).toBe(true);
    const c2 = second.client;
    await expect.poll(() => stateOf(c2, runId), POLL).toBe('completed');
    // Deltas placed at their offsets give the message the Core stored.
    const rebuilt = text.filter((t) => t !== undefined).reduce((acc, t) => acc + t, '');
    const stored = readDb(
      (db) =>
        db
          .prepare("select text from messages where run_id = ? and author_kind = 'agent'")
          .pluck()
          .get(runId) as string,
    );
    expect(stored).toBe(parts.join(''));
    expect(stored.startsWith(rebuilt) || rebuilt === stored).toBe(true);
    // Without the reload the same script produces the same message.
    replies.push(textReply(parts));
    const again = await send(c2, conversationId, 'say four words again');
    await expect.poll(() => stateOf(c2, again), POLL).toBe('completed');
    second.close();
    const plain = readDb(
      (db) =>
        db
          .prepare("select text from messages where run_id = ? and author_kind = 'agent'")
          .pluck()
          .get(again) as string,
    );
    expect(plain).toBe(stored);
  });

  it('S14: an agent-day budget crossed mid-run holds the run `budget`; raising it resumes the run', async () => {
    const { client, agentId, conversationId } = await boot('auto-edit');
    const model = readDb(
      (db) =>
        db.prepare('select catalogue_key from models where enabled = 1 limit 1').pluck().get() as
          string | null,
    );
    // The fake usage is 50 input tokens a step: at $400/MTok one step costs $0.02, above the
    // smallest agent-day budget ($0.01), so the run's second step crosses it.
    const key = model ?? 'ollama/fake';
    await client.providers.setPriceOverride({
      catalogueKey: key as never,
      rule: { base: { input: 400_000_000, output: 400_000_000 }, currency: 'USD' },
    });
    await client.guardrails.setBudget({
      scope: 'agent-day',
      agentId: agentId as never,
      limitMicroUsd: 10_000,
      basis: 'equivalent',
    });
    replies.push(
      toolCall('write_file', { path: 'a.md', content: 'a' }),
      textReply(['Both ', 'written.']),
    );
    const runId = await send(client, conversationId, 'write a.md');
    await expect.poll(() => stateOf(client, runId), POLL).toBe('held');
    expect(JSON.stringify(await client.runs.get({ id: runId as never }))).toContain('budget');
    await client.guardrails.setBudget({
      scope: 'agent-day',
      agentId: agentId as never,
      limitMicroUsd: 100_000_000,
      basis: 'equivalent',
    });
    // No resume call: the scheduler's next pass finds the hold condition gone (L06 §4.2).
    await expect.poll(() => stateOf(client, runId), POLL).toBe('completed');
  });
});
