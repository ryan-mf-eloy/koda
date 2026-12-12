import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Approvals } from '../../guardrails';
import { migratedTestDb } from '../../db/testing';
import { engineHarness, type EngineHarness } from '../runs/testing';
import { createCallApprovals } from './call-approvals';

/** The call side of approvals (L06 row 13) over S's real engine core (temp database). */

let h: EngineHarness;
beforeEach(() => {
  h = engineHarness(migratedTestDb());
});
afterEach(() => h.close());

function waitingCall(runId: string): string {
  const stepId = h.ids.next('stp');
  const run = h.run(runId) as { session_id: string; agent_id: string };
  h.db.write((tx) => {
    tx.conn
      .prepare(
        `insert into steps (id, run_id, session_id, ord, kind, status, created_at)
         values (?, ?, ?, 0, 'tool', 'denied', 0)`,
      )
      .run(stepId, runId, run.session_id);
    tx.conn
      .prepare(
        `insert into tool_calls (step_id, run_id, session_id, agent_id, executor, tool_name,
           args_json, args_digest, classes, unknown_class, status, view_kind, requested_at)
         values (?, ?, ?, ?, 'koda', 'write_file', '{}', ?, '["write"]', 0, 'denied', 'tool', 0)`,
      )
      .run(stepId, runId, run.session_id, run.agent_id, '0'.repeat(64));
  });
  return stepId;
}

describe('call approvals: Retry grants (adv-m3 engine #1)', () => {
  it('an allow settled in a transaction that rolls back grants nothing; a committed one grants once', () => {
    const { conversationId } = h.addAgent('Ada');
    const { runId } = h.send(conversationId, 'write it');
    const stepId = waitingCall(runId);
    const calls = createCallApprovals({
      ctx: h.ctx,
      transitions: h.core.transitions,
      approvals: {} as Approvals,
      decide: () => ({ decision: 'ask', reasonCodes: [] }) as never,
      unknown: () => ({
        resolveUnknown: () => undefined,
        runAgain: () => Promise.resolve(undefined),
      }),
    });
    expect(() =>
      h.db.write((tx) => {
        calls.calls.settle(stepId, { kind: 'allow' }, tx);
        throw new Error('answer rolled back');
      }),
    ).toThrow('answer rolled back');
    expect(calls.takeGrants(runId)).toEqual([]);
    h.db.write((tx) => calls.calls.settle(stepId, { kind: 'allow' }, tx));
    const granted = calls.takeGrants(runId);
    expect(granted).toHaveLength(1);
    expect(granted[0]?.toolName).toBe('write_file');
    expect(calls.takeGrants(runId)).toEqual([]);
  });
});
