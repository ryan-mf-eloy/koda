import type { HoldReason } from '@koda/contracts/entities/session';
import type { WriteTx } from '../../db';
import type { EngineCtx } from '../runs/context';
import { NON_TERMINAL_SQL, type RunRow } from '../runs/rows';

/**
 * Slot accounting of L06 §5.4: only `running` holds a slot, plus an external runtime's run while
 * `waiting_*` (its CLI turn is still open). Shared by the scheduler and by the transitions that
 * return a waiting run to `running` (rows 9/10, 12b, 16), which hold it when no slot is free.
 */

export interface Slots {
  global: number;
  agent: Map<string, number>;
  connection: Map<string, number>;
  writeTarget: Map<string, string>;
  writers: Map<string, string>;
}

type Candidate = Pick<RunRow, 'id' | 'agent_id' | 'provider_connection_id'>;
type Occupant = Candidate &
  Pick<RunRow, 'status' | 'started_at' | 'interrupted_at' | 'hold_reason'> & {
    target: string | null;
    has_slot: number;
  };

function keepsWriter(row: Occupant): boolean {
  // An interrupted run can be queued again after a different owner has already started.
  if (
    row.interrupted_at !== null ||
    row.status === 'interrupted' ||
    row.hold_reason === 'worktree-busy'
  )
    return false;
  return (
    row.started_at !== null ||
    row.status === 'running' ||
    row.status === 'waiting_input' ||
    row.status === 'waiting_approval'
  );
}

export function countSlots(tx: Pick<WriteTx, 'conn'>, excludeRunId?: string): Slots {
  const rows = tx.conn
    .prepare(
      `select r.id, r.agent_id, r.provider_connection_id, r.status, r.started_at, r.interrupted_at,
              r.hold_reason, case when r.permission_mode <> 'plan' then c.worktree_id end as target,
              r.status = 'running' or
              (r.runtime <> 'native' and r.status in ('waiting_approval', 'waiting_input')) as has_slot
         from runs r join conversations c on c.id = r.conversation_id
        where r.status in ${NON_TERMINAL_SQL} and (has_slot or c.worktree_id is not null)`,
    )
    .all() as Occupant[];
  const slots: Slots = {
    global: 0,
    agent: new Map(),
    connection: new Map(),
    writeTarget: new Map(),
    writers: new Map(),
  };
  for (const row of rows) {
    if (row.target) slots.writeTarget.set(row.id, row.target);
    if (row.id === excludeRunId) continue;
    // A native approval releases the model slot. Its continued turn still owns the checkout.
    if (row.target && keepsWriter(row)) slots.writers.set(row.target, row.id);
    if (row.has_slot) take(slots, row);
  }
  return slots;
}

export function take(slots: Slots, row: Candidate) {
  const tree = slots.writeTarget.get(row.id);
  if (tree) slots.writers.set(tree, row.id);
  slots.global += 1;
  slots.agent.set(row.agent_id, (slots.agent.get(row.agent_id) ?? 0) + 1);
  const conn = row.provider_connection_id;
  slots.connection.set(conn, (slots.connection.get(conn) ?? 0) + 1);
}

/** Return the blocking limit before admitting a new run or resuming a waiting one. */
export function limitFull(
  ctx: Pick<EngineCtx, 'agents' | 'settings' | 'limits' | 'git'>,
  slots: Slots,
  row: Candidate,
): HoldReason | null {
  const tree = slots.writeTarget.get(row.id);
  const writer = tree ? slots.writers.get(tree) : undefined;
  if ((tree && ctx.git?.busy(tree)) || (writer && writer !== row.id)) return 'worktree-busy';
  const taskLimit = ctx.agents.get(row.agent_id)?.taskLimit ?? 2;
  if ((slots.agent.get(row.agent_id) ?? 0) >= taskLimit) return 'agent-busy';
  if (slots.global >= ctx.settings.globalLimit()) return 'task-limit';
  const conn = row.provider_connection_id;
  if ((slots.connection.get(conn) ?? 0) >= ctx.limits.maxConcurrentRuns(conn)) return 'task-limit';
  return null;
}
