import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/websocket';
import Database from 'better-sqlite3';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { KodaClient } from '@koda/contracts/rpc';
import {
  defaultRoutes,
  startFakeProviderServer,
  type FakeProviderServer,
  type FakeReply,
  type FakeRoute,
} from '../fake-provider-http';
import { connectFakeModel } from './seed';
import { LEGS, REAL_CORE_LEG, type ContractBackend } from './transport';
import { validatingClient } from './validating-client';

/**
 * Package V (L06 §6.1, L01 §3.3, L28 §5.5). Shape cases of the frozen `system.v1.listRuns` /
 * `stopRuns` on both legs (the mock leg runs a case once the mock implements its paths), and the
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

    it('listRuns answers the frozen shape; an empty Core lists nothing', async (ctx) => {
      if (!ready().inScope('system.v1.listRuns')) ctx.skip();
      expect(await ready().client.system.v1.listRuns({})).toEqual({ items: [] });
      expect(await ready().client.system.v1.listRuns({ states: ['running', 'waiting'] })).toEqual({
        items: [],
      });
    });

    it('stopRuns with nothing to stop stops nothing', async (ctx) => {
      if (!ready().inScope('system.v1.stopRuns')) ctx.skip();
      expect(await ready().client.system.v1.stopRuns({ runIds: ['run_absent'] })).toEqual({
        stopped: 0,
      });
      expect(await ready().client.system.v1.stopRuns({})).toEqual({ stopped: 0 });
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Headless crash scenarios (L28 §5.5 S2, S2a): a real Core killed and restarted.

const ROOT = resolve(import.meta.dirname, '../..');
const CORE_CLI = resolve(ROOT, 'out/main/core-cli.js');
const DEV_ORIGIN = 'http://localhost:5173';

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => done(port));
    });
  });
}

async function waitForFile(path: string, ms: number): Promise<string> {
  const deadline = Date.now() + ms;
  for (;;) {
    const text = await readFile(path, 'utf8').then(
      (content) => content.trim(),
      () => '',
    );
    if (text !== '') return text;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${path}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

interface RealCore {
  client: KodaClient;
  child: ChildProcess;
  exited: Promise<number | null>;
  stop(): Promise<void>;
}

/** `koda-core serve` on `dataDir` with dev attach; `faults` is `KODA_FAULTS`. */
async function startCore(
  dirs: { dataDir: string; home: string },
  provider: FakeProviderServer,
  faults?: string,
): Promise<RealCore> {
  await rm(join(dirs.dataDir, 'dev-attach.token'), { force: true });
  const port = await freePort();
  const child = spawn(
    process.execPath,
    [
      CORE_CLI,
      'serve',
      '--data-dir',
      dirs.dataDir,
      '--listen',
      `127.0.0.1:${port}`,
      '--dev-attach',
    ],
    {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        PATH: process.env['PATH'] ?? '',
        HOME: dirs.home,
        USERPROFILE: dirs.home,
        KODA_TEST_PROVIDER_BASE: provider.url,
        KODA_TEST_HOOKS: '1',
        ...(faults ? { KODA_FAULTS: faults } : {}),
      },
    },
  );
  const exited = new Promise<number | null>((done) => child.once('exit', (code) => done(code)));
  const token = await waitForFile(join(dirs.dataDir, 'dev-attach.token'), 20_000);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/rpc`, { headers: { Origin: DEV_ORIGIN } });
  await new Promise<void>((done, fail) => {
    socket.once('open', () => done());
    socket.once('error', fail);
  });
  socket.send(token);
  const link = new RPCLink({ websocket: socket as unknown as globalThis.WebSocket });
  const { client } = validatingClient(createORPCClient(link) as KodaClient);
  return {
    client,
    child,
    exited,
    async stop() {
      socket.close();
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await exited;
    },
  };
}

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const SSE = { 'content-type': 'text/event-stream' };
const toolCall = (name: string, args: Record<string, unknown>): FakeReply => ({
  status: 200,
  headers: SSE,
  chunks: [
    line({
      id: 'c',
      object: 'chat.completion.chunk',
      created: 0,
      model: 'fake',
      choices: [
        {
          index: 0,
          delta: {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call_1',
                type: 'function',
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          },
          finish_reason: null,
        },
      ],
    }),
    line({
      id: 'c',
      object: 'chat.completion.chunk',
      created: 0,
      model: 'fake',
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    }),
    'data: [DONE]\n\n',
  ],
});

function agentForm(
  model: { providerId: string; modelId: string },
  mode: 'ask' | 'auto-edit',
): CreationForm {
  return {
    templateId: null,
    name: 'Crash bot',
    role: 'Helper',
    description: '',
    mascot: { seed: 'crash', shape: 'cloud', hue: 'moss', accessory: 'none' },
    providerId: model.providerId,
    modelId: model.modelId,
    effort: 'medium',
    instructions: 'Do exactly what the user asks, using the tools you have, then say done.',
    tools: [],
    skills: [],
    disabledSkills: [],
    knowledge: [],
    permissions: {
      mode,
      canSendMessages: false,
      canSpendMoney: false,
      canDeleteFiles: false,
      canPublish: false,
      audience: 'only-me',
    },
  };
}

/** The dead Core's previous start counts as stable (as if it had run 60 s, L01 §5.2 step 12). */
function markStable(dataDir: string): void {
  const db = new Database(join(dataDir, 'koda.db'));
  try {
    db.prepare("update kernel_meta set value = 'true' where key = 'boot.stable'").run();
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

  async function restart(dead: RealCore) {
    expect(await dead.exited).toBe(137);
    markStable(dirs.dataDir);
    const core = await startCore(dirs, provider);
    cores.push(core);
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
