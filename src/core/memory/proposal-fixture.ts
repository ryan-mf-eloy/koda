import { vi } from 'vitest';
import { createApprovals } from '../guardrails';
import type { Logger } from '../kernel';
import { memoryFixture, note, caller } from './memory-fixture';
import { resolveApproval } from './proposals';
import { createLibrary } from './library';
import { agentWrites } from './writes';

export function proposalFixture(
  t: Parameters<typeof memoryFixture>[0] & { logger: Logger },
  run: Parameters<typeof memoryFixture>[1],
  end: Parameters<typeof memoryFixture>[2],
) {
  const f = memoryFixture(t, run, end);
  const { d } = f;
  let warning: string | undefined;
  const approvals = createApprovals({
    ...d,
    logger: t.logger,
    runs: {
      facts: (id) => {
        const row = t.db.conn
          .prepare('SELECT conversation_id,unattended FROM runs WHERE id=?')
          .get(id) as { conversation_id: string; unattended: number };
        return {
          ...run,
          id,
          rootRunId: id,
          conversationId: row.conversation_id,
          unattended: !!row.unattended,
          runtime: 'native',
          status: 'running',
          holdReason: null,
        };
      },
      expired: vi.fn(),
      answered: vi.fn(),
      retried: vi.fn(),
      continuedWithout: vi.fn(),
    },
    calls: { info: vi.fn(), settle: vi.fn(), resolveUnknown: vi.fn(), decideAgain: vi.fn() },
    rules: { prepare: vi.fn() },
    vault: { unlocked: () => false },
    kill: { isEngaged: () => false },
    budgets: { extendRun: vi.fn() },
    log: {
      append: (_, evt, tx) => {
        if (evt.type === 'approval.resolved') warning = resolveApproval(d, tx, evt.approvalId);
      },
    },
    limits: () => ({
      attendedMinutes: 1440,
      unattendedMinutes: 30,
      remoteCallMinutes: 5,
      unattendedWallMinutes: 15,
      identicalCalls: 3,
      repeatedCallResults: 2,
      consecutiveFailures: 5,
    }),
  });
  end.push(async () => approvals.stop());
  d.approvals = {
    raise: approvals.raise,
    supersedeProposal(tx, id) {
      const changed = tx.conn
        .prepare(
          "UPDATE approvals SET state='cancelled',resolution_reason='superseded' WHERE id=? AND state='pending'",
        )
        .run(id).changes;
      if (changed) resolveApproval(d, tx, id);
      return !!changed;
    },
  };
  const writes = agentWrites(d),
    library = createLibrary(d);
  const messageId = t.ids.next('msg');
  const context = () => ({ runId: run.runId, messageId, callId: t.ids.ulid() });
  const remember = (
    patch: Partial<{
      kind: 'fact' | 'project';
      title: string;
      content: string;
      pin: boolean;
      scope: 'agent' | 'workspace';
    }> = {},
  ) => writes.remember({ ...note, ...patch }, context());
  const last = () =>
    approvals.get(
      String(
        t.db.conn.prepare('SELECT id FROM approvals ORDER BY rowid DESC LIMIT 1').pluck().get(),
      ),
    );
  const answer = async (answer: 'allow-once' | 'deny' | 'always-allow' = 'allow-once') => {
    warning = undefined;
    await approvals.answer({ approvalId: last().id, answer }, caller.principal);
    return warning;
  };
  const get = async (id: string) => library.get({ id: id as `mem_${string}` }, caller);
  return {
    ...f,
    t,
    run,
    writes,
    library,
    messageId,
    context,
    remember,
    last,
    answer,
    get,
    approvals,
  };
}
