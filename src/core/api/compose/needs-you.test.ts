import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEventStore, createKernelMeta } from '../../db';
import { migratedTestDb, type MigratedTestDb } from '../../db/testing';
import { createInbox, createNeedsYou, type InboxService, type NeedsYouService } from '../../inbox';
import {
  AGENT,
  CONVERSATION,
  SESSION,
  seedBase,
  seedRun,
  tid,
} from '../../guardrails/approvals/testing';
import { inboxSourcesOf } from './needs-you';

/**
 * The adapters of package A wave 2 over the real `runs`, `approvals` and `tool_calls` tables:
 * what the consumers see of them (L25 §5.13, R106), end to end with the event store.
 */

let t: MigratedTestDb;
let inbox: InboxService;
let ny: NeedsYouService;
let record: (name: string, payload: Record<string, unknown>) => void;

const RUN = tid('run', 1);
const RUN2 = tid('run', 2);
const STEP = tid('stp', 1);
const APR = tid('apr', 1);

beforeEach(() => {
  t = migratedTestDb();
  seedBase(t.db);
  const events = createEventStore({ db: t.db, clock: t.clock, ids: t.ids });
  record = (name, payload) =>
    t.db.write((tx) => {
      events.append(tx, { name, principal: 'system', payload: payload as never });
      t.feed.append(tx, [{ topic: 'conversations', entityId: CONVERSATION, op: 'upsert' }]);
    });
  inbox = createInbox({ ...t, bus: { emit: () => {} } });
  inbox.attachNeedsYou();
  ny = createNeedsYou({
    db: t.db,
    feed: t.feed,
    meta: createKernelMeta({ db: t.db, clock: t.clock }),
    clock: t.clock,
    inbox,
    sources: inboxSourcesOf(t.db),
    bus: { emit: () => {} },
    warn: () => {},
    onFeedAppended: (handler) => t.bus.on('feed.appended', () => handler()),
  });
  ny.start();
});
afterEach(() => {
  ny.stop();
  inbox.stop();
  t.close();
});

const set = (sql: string, ...args: (string | number | null)[]) =>
  t.db.write((tx) => tx.conn.prepare(sql).run(...args));

const runPayload = (runId: string, extra: Record<string, unknown> = {}) => ({
  runId,
  sessionId: SESSION,
  trigger: 'user',
  ...extra,
});

function insertApproval(id: string, runId: string, kind: string, blocking: number): void {
  set(
    `insert into approvals (id, kind, blocking, run_id, conversation_id, agent_id, tool_name,
       reason_codes, details, options, requested_at, expires_at)
     values (?, ?, ?, ?, ?, ?, 'send_email', '[]', '[]', '[]', ?, ?)`,
    id,
    kind,
    blocking,
    runId,
    CONVERSATION,
    AGENT,
    t.clock.now(),
    t.clock.now() + 3_600_000,
  );
}

describe('inboxSourcesOf over the real tables', () => {
  it('a run waiting on a blocking approval is one run: row with the agent name and the card title', () => {
    seedRun(t.db, RUN, [STEP]);
    insertApproval(APR, RUN, 'tool', 1);
    set("update runs set status = 'waiting_approval' where id = ?", RUN);
    record('approval.requested', {
      approvalId: APR,
      kind: 'tool',
      runId: RUN,
      answerableBy: 'any',
    });
    expect(ny.list({}).items).toMatchObject([
      {
        key: `run:${RUN}`,
        reason: 'approval',
        approvalId: APR,
        agentId: AGENT,
        conversationId: CONVERSATION,
        title: { key: 'inbox.decision.tool', params: { agent: 'Ada', title: 'send_email' } },
      },
    ]);
    expect(inbox.counts().needsYou).toBe(1);
  });

  it('a held run and a run with an unknown tool call are rows; a task-limit hold is not', () => {
    seedRun(t.db, RUN, [STEP]);
    seedRun(t.db, RUN2);
    set("update runs set status = 'held', hold_reason = 'task-limit' where id = ?", RUN2);
    record('run.held', runPayload(RUN2, { reason: 'task-limit' }));
    expect(ny.list({}).items).toEqual([]);
    set("update tool_calls set status = 'unknown' where step_id = ?", STEP);
    set("update runs set status = 'paused' where id = ?", RUN);
    record('step.outcome_unknown', { runId: RUN, stepId: STEP });
    expect(ny.list({}).items).toMatchObject([{ key: `run:${RUN}`, reason: 'unknown' }]);
  });

  it('rebuilds the same rows from the tables after the cursor is lost', () => {
    seedRun(t.db, RUN, [STEP]);
    seedRun(t.db, RUN2);
    insertApproval(APR, RUN, 'tool', 1);
    set("update runs set status = 'waiting_approval' where id = ?", RUN);
    set("update runs set status = 'held', hold_reason = 'budget' where id = ?", RUN2);
    const standalone = tid('apr', 2);
    insertApproval(standalone, RUN2, 'memory.write', 0);
    record('approval.requested', {
      approvalId: APR,
      kind: 'tool',
      runId: RUN,
      answerableBy: 'any',
    });
    record('run.held', runPayload(RUN2, { reason: 'budget' }));
    record('approval.requested', {
      approvalId: standalone,
      kind: 'memory.write',
      runId: RUN2,
      answerableBy: 'any',
    });
    const shape = () =>
      ny
        .list({})
        .items.map((row) => [row.key, row.reason, row.inboxItemId])
        .sort();
    const before = shape();
    expect(before).toHaveLength(3);
    set("delete from kernel_meta where key = 'consumer.needs-you'");
    set('delete from needs_you');
    ny.rebuild();
    expect(shape()).toEqual(before);
  });
});
