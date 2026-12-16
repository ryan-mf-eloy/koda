import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { resolveExpired } from './m3-expired-approval';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
  type FakeReply,
  type FakeRoute,
} from '../fake-provider-http';
import { CORE_CLI, agentForm, startCore, toolCall, type RealCore } from './real-core';
import { connectFakeModel } from './seed';
import { LEGS, REAL_CORE_LEG, type ContractBackend } from './transport';

/**
 * Package V (L06 §6.1, L01 §3.3, L28 §5.5). Shape cases of the frozen `system.v1.listRuns` /
 * `stopRuns` on both legs, and the
 * headless crash scenarios S2 and S2a against a real `koda-core` test build: the Core is killed
 * at a named fault point (`KODA_FAULTS`, test builds only) during a tool call, restarted on the
 * same data dir, and recovered before it serves anything.
 */

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`system.v1 runs on the ${leg.name} Core (L01 §3.3)`, () => {
    let backend: ContractBackend | undefined;
    const ready = (): ContractBackend => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend;
    };
    beforeAll(async () => {
      backend = await leg.factory('empty');
    }, 60_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it('listRuns answers the frozen shape; an empty Core lists nothing', async () => {
      expect(await ready().client.system.v1.listRuns({})).toEqual({ items: [] });
      expect(await ready().client.system.v1.listRuns({ states: ['running', 'waiting'] })).toEqual({
        items: [],
      });
    });

    it('stopRuns with nothing to stop stops nothing', async () => {
      expect(await ready().client.system.v1.stopRuns({ runIds: ['run_absent'] })).toEqual({
        stopped: 0,
      });
      expect(await ready().client.system.v1.stopRuns({})).toEqual({ stopped: 0 });
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Headless crash scenarios (L28 §5.5 S2, S2a): a real Core killed and restarted.

/** The dead Core's previous start counts as stable (as if it had run 60 s, L01 §5.2 step 12). */
function markStable(dataDir: string, expired?: string): void {
  const db = new Database(join(dataDir, 'koda.db'));
  try {
    db.prepare("update kernel_meta set value = 'true' where key = 'boot.stable'").run();
    // Model a missed deadline while this isolated Core was down. Recovery must expire the
    // approval itself and hold the run before another model call can start.
    if (expired)
      expect(
        db
          .prepare("update approvals set expires_at = requested_at where id=? and state='pending'")
          .run(expired).changes,
      ).toBe(1);
  } finally {
    db.close();
  }
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) return filesUnder(path);
    return stat.isFile() ? [path] : [];
  });
}

describe.skipIf(!REAL_CORE_LEG)('crash scenarios on a real koda-core (L28 §5.5)', () => {
  const replies: FakeReply[] = [];
  const scripted: FakeRoute = (r) =>
    r.method === 'POST' && r.path.endsWith('/chat/completions') ? replies.shift() : undefined;
  let provider: FakeProviderServer;
  let root: string;
  let dirs: { dataDir: string; home: string };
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

  async function firstCore(faults: string, mode: 'ask' | 'auto-edit') {
    root = await mkdtemp(join(tmpdir(), 'koda-crash-'));
    dirs = { dataDir: join(root, 'data'), home: join(root, 'home') };
    await mkdir(dirs.dataDir);
    await mkdir(dirs.home);
    await writeFile(join(dirs.dataDir, '.koda-dev'), '');
    const core = await startCore(dirs, provider, faults);
    cores.push(core);
    const model = await connectFakeModel(core.client, provider.url);
    const agent = (await core.client.agents.create({ form: agentForm(model, mode) })).value;
    const dm = (await core.client.conversations.create({ kind: 'dm', agentIds: [agent.id] })).value;
    return { core, conversationId: dm.id };
  }

  async function restart(dead: RealCore, expired?: string) {
    const code = await dead.exited;
    if (!expired) expect(code).toBe(137);
    else if (process.platform === 'win32') {
      // Windows reports process termination with an exit code instead of a Unix signal.
      expect(code).toEqual(expect.any(Number));
      expect(code).not.toBe(0);
    } else expect(dead.child.signalCode).toBe('SIGKILL');
    const lock = () =>
      JSON.parse(readFileSync(join(dirs.dataDir, 'koda.lock.json'), 'utf8')) as unknown;
    expect(lock()).toMatchObject({ pid: dead.child.pid, devAttach: true });
    expect(existsSync(join(dirs.dataDir, 'dev-attach.token'))).toBe(true);
    markStable(dirs.dataDir, expired);
    const core = await startCore(dirs, provider);
    cores.push(core);
    expect(lock()).toMatchObject({ pid: core.child.pid, devAttach: true });
    return core;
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

  /** Allows each tool approval the run raises until the Core dies at its fault point. */
  async function untilKilled(core: RealCore): Promise<void> {
    let dead = false;
    void core.exited.then(() => (dead = true));
    const deadline = Date.now() + 30_000;
    while (!dead && Date.now() < deadline) {
      const pending = await core.client.approvals
        .list({ kind: 'tool' })
        .then((p) => p.items)
        .catch(() => []);
      for (const a of pending) {
        await core.client.approvals
          .answer({ approvalId: a.id, answer: 'allow-once' })
          .catch(() => undefined);
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(dead).toBe(true);
  }

  const stateOf = async (client: KodaClient, runId: string) =>
    (await client.runs.get({ id: runId as never })).state;

  it.each(['retry', 'continueWithout'] as const)(
    'L09 AC 16: %s after a deadline passed while offline',
    async (action) => {
      const { core, conversationId } = await firstCore('', 'ask');
      replies.push(toolCall('write_file', { path: 'waiting.txt', content: 'only after approval' }));
      const runId = await send(core.client, conversationId, 'write waiting.txt');
      await expect
        .poll(() => stateOf(core.client, runId), { timeout: 15_000 })
        .toBe('waiting_approval');
      const [approval] = (await core.client.approvals.list({ kind: 'tool' })).items;
      if (!approval?.expiresAt) throw new Error('expected a pending tool approval');
      expect((await core.client.test.crash({ process: 'core' })).value).toEqual({ ok: true });
      const second = await restart(core, approval.id);
      const files = () => filesUnder(dirs.home).filter((file) => file.endsWith('waiting.txt'));
      expect(files()).toEqual([]);
      const check = await resolveExpired(second.client, approval, action);
      await expect.poll(() => stateOf(second.client, runId), { timeout: 15_000 }).toBe('completed');
      await check();
      expect(files()).toHaveLength(action === 'retry' ? 1 : 0);
    },
  );

  it('S2a: a kill during write_file fails the call run.interrupted, raises no approval, re-queues the run once', async () => {
    const { core, conversationId } = await firstCore('tool.afterStarted:exit', 'auto-edit');
    replies.push(toolCall('write_file', { path: 's2a.txt', content: 'cut' }));
    const runId = await send(core.client, conversationId, 'write s2a.txt');
    await untilKilled(core);
    const second = await restart(core);
    await expect.poll(() => stateOf(second.client, runId), { timeout: 20_000 }).toBe('completed');
    expect((await second.client.approvals.list({ kind: 'outcome_unknown' })).items).toEqual([]);
    const db = new Database(join(dirs.dataDir, 'koda.db'), { readonly: true });
    try {
      expect(
        db
          .prepare("select status, error_code from tool_calls where tool_name = 'write_file'")
          .get(),
      ).toEqual({ status: 'failed', error_code: 'run.interrupted' });
      expect(db.prepare('select recovery_count from runs where id = ?').pluck().get(runId)).toBe(1);
      const requeued = db
        .prepare(
          `select count(*) from session_events where run_id = ? and type = 'run.state_changed'
             and payload like '%"from":"interrupted","to":"queued"%'`,
        )
        .pluck()
        .get(runId);
      expect(requeued).toBe(1);
    } finally {
      db.close();
    }
  }, 90_000);

  it('S2: a kill during a shell call leaves it unknown; resume is refused; skip runs nothing twice and the run resumes', async (ctx) => {
    const { core, conversationId } = await firstCore('tool.beforeFinished:exit', 'auto-edit');
    const state = await core.client.guardrails.state({});
    if (!state.sandbox.some((s) => s.target === 'local' && s.status === 'active')) {
      ctx.skip(); // `execute` needs the sandbox (L09 §5.10); this machine has none.
    }
    replies.push(toolCall('shell', { command: 'echo ran >> s2-counter.txt' }));
    const runId = await send(core.client, conversationId, 'count once');
    await untilKilled(core);
    const second = await restart(core);
    expect(await stateOf(second.client, runId)).toBe('interrupted');
    const [unknown] = (await second.client.approvals.list({ kind: 'outcome_unknown' })).items;
    expect(unknown?.options).toEqual(['happened', 'run_again', 'skip']);
    await expect(second.client.runs.resume({ runId: runId as never })).rejects.toMatchObject({
      code: 'run.outcome_unknown',
    });
    if (!unknown) return;
    await second.client.approvals.answer({ approvalId: unknown.id, answer: 'skip' });
    await second.client.runs.resume({ runId: runId as never });
    await expect.poll(() => stateOf(second.client, runId), { timeout: 20_000 }).toBe('completed');
    // L28 AC 7: the command ran at most once (the counter has one line, or none where the
    // sandboxed shell cannot run), and the call was never started again.
    const counters = filesUnder(dirs.home).filter((f) => f.endsWith('s2-counter.txt'));
    expect(counters.length).toBeLessThanOrEqual(1);
    for (const file of counters) expect(readFileSync(file, 'utf8')).toBe('ran\n');
    const db = new Database(join(dirs.dataDir, 'koda.db'), { readonly: true });
    try {
      expect(
        db.prepare("select count(*) from session_events where type = 'tool.started'").pluck().get(),
      ).toBe(1);
    } finally {
      db.close();
    }
  }, 90_000);
});
