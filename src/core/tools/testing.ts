import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { ApprovalAnswer } from '@koda/contracts/entities/approval';
import { SESSION_EVENT_PAYLOADS } from '@koda/contracts/entities/session-events';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { ChangeFeed, Db } from '../db';
import type { Decision, DecisionInput, RaiseApprovalInput } from '../guardrails';
import type { FakeClock, IdGenerator } from '../kernel';
import type { StreamingProcess, StreamingSpawner, Workspace } from '../workspace';
import { createLocalWorkspace, isWithin, rootsGuard } from '../workspace';
import type {
  ToolApprovals,
  ToolBlobs,
  ToolCoveredWrites,
  ToolGuardrails,
  ToolScope,
  ToolScopes,
  ToolSessionLog,
  ToolTaint,
} from './ports';

/**
 * Test-only fakes for the ports T consumes from S, G, A, M, P and storage (M3 breakdown §2.6).
 * Each validates what it is handed the way the real module will (session event payloads are
 * parsed against the contract catalogue).
 */

export interface TestDb {
  db: Db;
  feed: ChangeFeed;
  clock: FakeClock;
  ids: IdGenerator;
  dir: string;
}

export interface Seeded {
  agentId: string;
  conversationId: string;
  sessionId: string;
  runId: string;
}

/** An agent, a DM, a session and a running run (the FKs every tool call needs). */
export function seedRun(t: TestDb): Seeded {
  const agentId = t.ids.next('agt');
  const conversationId = t.ids.next('cnv');
  const sessionId = t.ids.next('ses');
  const runId = t.ids.next('run');
  t.db.write(({ conn }) => {
    conn
      .prepare(
        `insert into agents (id, name, name_key, role, mascot_seed, mascot_shape, mascot_hue,
           output_dir, sort_key, created_at, updated_at)
         values (?, 'Ada', ?, 'Writer', 's', 'bean', 'fog', '/out', 1, 0, 0)`,
      )
      .run(agentId, `ada-${agentId}`);
    conn
      .prepare(
        `insert into conversations (id, kind, title, lead_agent_id, created_at, updated_at)
         values (?, 'dm', 'Ada', ?, 0, 0)`,
      )
      .run(conversationId, agentId);
    conn
      .prepare(
        `insert into sessions (id, conversation_id, opened_reason, seed, created_at)
         values (?, ?, 'new', 'empty', 0)`,
      )
      .run(sessionId, conversationId);
    conn
      .prepare(
        `insert into runs (id, session_id, conversation_id, agent_id, trigger, initiating_principal,
           queue_ord, runtime, model_id, provider_connection_id, effort, permission_mode,
           root_run_id, status, queued_at, updated_at)
         values (?, ?, ?, ?, 'user', 'local-desktop', 1, 'native', 'prv_1:m', 'prv_1', 'medium',
           'ask', ?, 'running', 0, 0)`,
      )
      .run(runId, sessionId, conversationId, agentId, runId);
  });
  return { agentId, conversationId, sessionId, runId };
}

export interface LoggedEvent {
  sessionId: string;
  type: string;
  stepId: string | null;
  payload: Record<string, unknown>;
}

/** S: writes `steps` and `session_events` rows; payloads must match the contract catalogue. */
export function fakeSessionLog(t: TestDb) {
  const outputs: { stepId: string; text: string }[] = [];
  const log: ToolSessionLog = {
    openToolStep(tx, step) {
      const ord = Number(
        tx.conn
          .prepare('select coalesce(max(ord) + 1, 0) from steps where run_id = ?')
          .pluck()
          .get(step.runId),
      );
      tx.conn
        .prepare(
          `insert into steps (id, run_id, session_id, ord, kind, status, created_at)
           values (?, ?, ?, ?, 'tool', 'pending', ?)`,
        )
        .run(step.stepId, step.runId, step.sessionId, ord, t.clock.now());
    },
    setStepStatus(tx, stepId, status, endedAt) {
      tx.conn
        .prepare('update steps set status = ?, ended_at = ? where id = ?')
        .run(status, endedAt, stepId);
    },
    append(tx, e) {
      const payload = SESSION_EVENT_PAYLOADS[e.type].parse(e.payload);
      const seq = Number(
        tx.conn
          .prepare('select coalesce(max(seq), 0) + 1 from session_events where session_id = ?')
          .pluck()
          .get(e.sessionId),
      );
      tx.conn
        .prepare(
          `insert into session_events (session_id, seq, type, v, at, principal, run_id, step_id,
             payload) values (?, ?, ?, 1, ?, 'agent', ?, ?, ?)`,
        )
        .run(e.sessionId, seq, e.type, t.clock.now(), e.runId, e.stepId, JSON.stringify(payload));
    },
    publishOutput(_sessionId, stepId, text) {
      outputs.push({ stepId, text });
    },
  };
  const events = (sessionId: string): LoggedEvent[] =>
    (
      t.db.conn
        .prepare(
          'select session_id, type, step_id, payload from session_events where session_id = ? order by seq',
        )
        .all(sessionId) as {
        session_id: string;
        type: string;
        step_id: string | null;
        payload: string;
      }[]
    ).map((r) => ({
      sessionId: r.session_id,
      type: r.type,
      stepId: r.step_id,
      payload: JSON.parse(r.payload) as Record<string, unknown>,
    }));
  return { log, outputs, events };
}

/** G: `decide` scripted per call (default allow); shell lines classed `execute`. */
export function fakeGuardrails(decide?: (input: DecisionInput) => Partial<Decision>) {
  const inputs: DecisionInput[] = [];
  const guardrails: ToolGuardrails = {
    decide(input) {
      inputs.push(input);
      return {
        decision: 'allow',
        reasonCodes: [],
        effectiveMode: 'ask',
        taint: 'clean',
        ruleId: null,
        details: null,
        ...decide?.(input),
      };
    },
    shellClasses: (command): readonly ToolClass[] =>
      /^(ls|cat|echo|pwd|git status)\b/.test(command) ? ['read'] : ['execute'],
  };
  return { guardrails, inputs };
}

/** A: approvals held in memory; the test answers them. */
export function fakeApprovals(ids: IdGenerator) {
  const raised: (RaiseApprovalInput & { approvalId: string })[] = [];
  const waiters = new Map<string, (a: ApprovalAnswer | 'expired' | 'cancelled') => void>();
  const answers = new Map<string, ApprovalAnswer | 'expired' | 'cancelled'>();
  const approvals: ToolApprovals = {
    raise(input) {
      const approvalId = ids.next('apr');
      raised.push({ ...input, approvalId });
      return { approvalId };
    },
    wait(approvalId, signal) {
      const known = answers.get(approvalId);
      if (known) return Promise.resolve(known);
      return new Promise((resolve) => {
        waiters.set(approvalId, resolve);
        signal.addEventListener('abort', () => resolve('cancelled'), { once: true });
      });
    },
  };
  const answer = (approvalId: string, a: ApprovalAnswer | 'expired' | 'cancelled') => {
    answers.set(approvalId, a);
    waiters.get(approvalId)?.(a);
  };
  return { approvals, raised, answer };
}

/** G: taint recorded in memory. */
export function fakeTaint() {
  const untrusted: { sessionId: string; source: string; origin: string | null }[] = [];
  const taintedFiles = new Set<string>();
  const taint: ToolTaint = {
    recordUntrusted: (_tx, input) => untrusted.push(input),
    fileTainted: (realPath, sha) => taintedFiles.has(`${realPath}#${sha}`),
  };
  return { taint, untrusted, taintedFiles };
}

/** M: the covered-write protocol, with a lock switch and an in-memory overlay. */
export function fakeCovered() {
  const state = { unlocked: true };
  const macs: string[] = [];
  const overlays = new Map<string, { classesOverride?: string; enabled?: string }>();
  const covered: ToolCoveredWrites = {
    vaultUnlocked: () => state.unlocked,
    prepare: (change) => Promise.resolve({ ticket: change.key }),
    rowMac: (_tx, key) => macs.push(key),
    narrow(_tx, key, column, value) {
      const o = overlays.get(key) ?? {};
      overlays.set(
        key,
        column === 'enabled' ? { ...o, enabled: value } : { ...o, classesOverride: value },
      );
    },
    overlay: (key) => overlays.get(key) ?? null,
  };
  return { covered, state, macs, overlays };
}

/** Storage: blob rows (for the FK) with the bytes in memory. */
export function fakeBlobs(t: TestDb) {
  const bytes = new Map<string, Uint8Array>();
  const blobs: ToolBlobs = {
    put(data) {
      const id = t.ids.next('blb');
      t.db.write(({ conn }) =>
        conn
          .prepare(
            `insert into blobs (id, size_bytes, mime, created_at) values (?, ?, 'text/plain', ?)`,
          )
          .run(id, data.length, t.clock.now()),
      );
      bytes.set(id, data.slice());
      return Promise.resolve({ id });
    },
    size: (id) => bytes.get(id)?.length ?? null,
    read: (id, offset, length) =>
      Promise.resolve((bytes.get(id) ?? new Uint8Array()).slice(offset, offset + length)),
  };
  return { blobs, bytes };
}

export interface ScriptedChild {
  request: Parameters<StreamingSpawner['spawn']>[0];
  pid: number;
  signals: string[];
  stdin: string[];
  emit(text: string): void;
  exit(code: number | null, signal?: string | null): void;
}

/** P: a scripted spawner (no `child_process` in Core tests, M3 breakdown §4.1 rule 1). */
export function scriptedSpawner(script: (child: ScriptedChild) => void = (c) => c.exit(0)) {
  const children: ScriptedChild[] = [];
  let pid = 7000;
  const spawner: StreamingSpawner = {
    spawn(request) {
      const queue: Uint8Array[] = [];
      let wake: (() => void) | null = null;
      let ended = false;
      let done: (r: { exitCode: number | null; signal: string | null }) => void = () => undefined;
      const exited = new Promise<{ exitCode: number | null; signal: string | null }>((r) => {
        done = r;
      });
      const child: ScriptedChild = {
        request,
        pid: (pid += 1),
        signals: [],
        stdin: [],
        emit(text) {
          if (ended) return;
          queue.push(new TextEncoder().encode(text));
          wake?.();
        },
        exit(code, signal = null) {
          if (ended) return;
          ended = true;
          wake?.();
          done({ exitCode: code, signal });
        },
      };
      children.push(child);
      async function* output(): AsyncGenerator<Uint8Array> {
        for (;;) {
          const chunk = queue.shift();
          if (chunk) yield chunk;
          else if (ended) return;
          else await new Promise<void>((r) => (wake = r));
        }
      }
      const proc: StreamingProcess = {
        processId: `prc_fake${child.pid}`,
        pid: child.pid,
        pgid: child.pid,
        output: output(),
        exited,
        kill(signal = 'SIGTERM') {
          child.signals.push(signal);
          if (signal === 'SIGKILL') child.exit(null, 'SIGKILL');
        },
        write: (data) => child.stdin.push(new TextDecoder().decode(data)),
        endInput: () => undefined,
      };
      queueMicrotask(() => script(child));
      return Promise.resolve(proc);
    },
  };
  return { spawner, children };
}

/** A scope rooted at `<dir>/work` on a real `LocalWorkspace` (writes inside the root only). */
export function fakeScopes(t: TestDb, spawner: StreamingSpawner) {
  const root = join(t.dir, 'work');
  const tempDir = join(t.dir, 'run-tmp');
  const denied = join(t.dir, 'home', '.ssh');
  const aws = join(t.dir, 'home', '.aws');
  const dataDir = join(t.dir, 'data');
  for (const d of [root, tempDir, denied, aws, dataDir]) mkdirSync(d, { recursive: true });
  let n = 0;
  const workspace: Workspace = createLocalWorkspace({
    guard: rootsGuard({ readRoots: [t.dir], writeRoots: [root], denylist: [denied, aws, dataDir] }),
    clock: t.clock,
    token: () => (n += 1).toString(16).padStart(8, '0'),
    trashDir: join(t.dir, 'trash'),
    sandbox: 'active',
    spawner,
  });
  const scope: ToolScope = {
    workingRoot: root,
    tempDir,
    hostId: null,
    workspace,
    async resolvePath(path) {
      const real = await workspace.realpath(isAbsolute(path) ? path : join(root, path));
      return { real, inRoots: isWithin(real, root) };
    },
  };
  const scopes: ToolScopes = { forRun: () => Promise.resolve(scope) };
  return { scopes, scope, root, denied, aws, dataDir };
}
