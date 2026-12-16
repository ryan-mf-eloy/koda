import * as z from 'zod';
import { MemoryIdSchema } from '@koda/contracts/entities/memory';
import type { ReasonCode } from '@koda/contracts/entities/guardrails';
import type { WriteTx } from '../db';
import type { MemoryDeps } from './ports';
import { lookup, validate, type Row } from './rows';
import { settle } from './library';
import { charge, runFacts, type Call, type Facts } from './run';
import { counts, erase, updated } from './mutations';
import { digest } from './inference';

const Subject = z.strictObject({
  action: z.enum(['save', 'pin', 'delete']),
  id: MemoryIdSchema,
  stamp: z.string().length(64),
  pin: z.boolean(),
});
type Action = z.output<typeof Subject>['action'];
function stamp(r: Row) {
  return digest([
    r.seq,
    r.kind,
    r.title,
    r.content,
    r.pinned,
    r.tainted,
    r.source,
    r.updated_at,
    r.scope,
    r.agent_id ?? '',
  ]);
}
export function propose(
  d: MemoryDeps,
  tx: WriteTx,
  run: Facts,
  call: Call,
  r: Row,
  action: Action,
  pin = false,
) {
  const reasons: ReasonCode[] = [];
  if (pin) reasons.push('pin_request');
  if (run.tainted || run.exposed) reasons.push('tainted_persistent');
  if (!reasons.length || run.external || !r.agent_id) reasons.push('protected_record');
  const rows = [{ labelKey: 'approval.memory.title', value: r.title }];
  for (let start = 0; start < r.content.length; start += 2000)
    rows.push({ labelKey: 'approval.memory.content', value: r.content.slice(start, start + 2000) });
  if (pin) rows.push({ labelKey: 'approval.memory.pin', value: 'true' });
  if (call.recorded)
    for (const source of call.recorded.sources.slice(0, 16)) {
      if (!d.redactor.containsSecret(source))
        rows.push({ labelKey: 'approval.memory.source', value: source });
    }
  const remove = action === 'delete';
  const { approvalId } = d.approvals.raise(
    {
      kind: remove ? 'memory.delete' : 'memory.write',
      runId: run.runId,
      messageId: call.messageId,
      stepId: null,
      details: { external: run.external, global: false, rows },
      alwaysOffered: false,
      options: ['allow-once', 'deny'],
      reasonCodes: reasons,
      subjectRef: JSON.stringify({ action, id: r.id, stamp: stamp(r), pin }),
      toolName: remove ? 'forget_memory' : 'remember',
      classes: [remove ? 'delete' : 'write'],
    },
    tx,
  );
  if (action === 'save')
    tx.conn.prepare('UPDATE memories SET approval_id=? WHERE id=?').run(approvalId, r.id);
  if (!remove)
    d.appendBlock(tx, {
      messageId: call.messageId,
      memoryId: r.id,
      status: 'pending',
      approvalId,
      text: r.title,
    });
  return approvalId;
}
interface Approval {
  state: string;
  kind: string;
  answer: string | null;
  run_id: string;
  agent_id: string;
  subject_ref: string | null;
  message_id: string;
}
function subjectOf(a: Approval) {
  try {
    return Subject.parse(JSON.parse(a.subject_ref ?? ''));
  } catch {
    return;
  }
}
export function resolveApproval(d: MemoryDeps, tx: WriteTx, id: string) {
  const a = tx.conn
    .prepare(
      `SELECT state,kind,answer,run_id,agent_id,subject_ref,message_id FROM approvals
 WHERE id=? AND kind IN ('memory.write','memory.delete')`,
    )
    .get(id) as Approval | undefined;
  if (!a || a.state === 'pending') return;
  const subject = subjectOf(a);
  if (!subject || (subject.action === 'delete') !== (a.kind === 'memory.delete')) return;
  const row = lookup(tx.conn, subject.id);
  if (!row || (row.agent_id && row.agent_id !== a.agent_id)) return;
  const saving = subject.action === 'save';
  if (
    saving
      ? row.status !== 'pending' || row.approval_id !== id || row.run_id !== a.run_id
      : row.status !== 'active' || subject.stamp !== stamp(row)
  )
    return;
  const allowed = a.state === 'answered' && a.answer === 'allow-once';
  if (allowed) {
    const facts = runFacts(d, a.run_id);
    if (facts.agentId !== a.agent_id || !facts.owner.memory_enabled) return;
    charge(d, tx, facts, true);
  }
  if (subject.action === 'delete') {
    if (allowed) erase(d, tx, [row], 'system', 'agent');
    return;
  }
  if (allowed) validate(d, row, !row.agent_id);
  const warning =
    allowed && subject.pin && counts(tx.conn, row.agent_id).pinned >= 20
      ? ('memory.pin_limit' as const)
      : undefined;
  if (saving) settle(d, tx, row, allowed, subject.pin && !warning, 'system');
  else if (allowed && !warning) {
    tx.conn
      .prepare('UPDATE memories SET pinned=1,updated_at=? WHERE id=?')
      .run(d.clock.now(), row.id);
    updated(d, tx, row, 'system', false);
  }
  d.appendBlock(tx, {
    messageId: a.message_id,
    memoryId: row.id,
    text: row.title,
    status: allowed ? 'saved' : 'rejected',
    approvalId: id,
    ...(warning ? { warning } : {}),
  });
  return warning;
}
