import type { HoldReason } from '@koda/contracts/entities/session';
import type { WriteTx } from '../../db';
import type { EngineCtx } from '../runs/context';
import type { RunRow } from '../runs/rows';

/**
 * Slot accounting of L06 §5.4: only `running` holds a slot, plus an external runtime's run while
 * `waiting_*` (its CLI turn is still open). Shared by the scheduler and by the transitions that
 * return a waiting run to `running` (rows 9/10, 12b, 16), which hold it when no slot is free.
 */

export interface Slots {
  global: number;
  agent: Map<string, number>;
  connection: Map<string, number>;
}

export function countSlots(tx: Pick<WriteTx, 'conn'>, excludeRunId?: string): Slots {
  const rows = tx.conn
    .prepare(
      `select id, agent_id, provider_connection_id from runs
        where status = 'running'
           or (runtime <> 'native' and status in ('waiting_approval', 'waiting_input'))`,
    )
    .all() as Pick<RunRow, 'id' | 'agent_id' | 'provider_connection_id'>[];
  const slots: Slots = { global: 0, agent: new Map(), connection: new Map() };
  for (const row of rows) {
    if (row.id === excludeRunId) continue;
    take(slots, row);
  }
  return slots;
}

export function take(slots: Slots, row: Pick<RunRow, 'agent_id' | 'provider_connection_id'>) {
  slots.global += 1;
  slots.agent.set(row.agent_id, (slots.agent.get(row.agent_id) ?? 0) + 1);
  const conn = row.provider_connection_id;
  slots.connection.set(conn, (slots.connection.get(conn) ?? 0) + 1);
}

/** The limit that is full for this run (`agent-busy` or `task-limit`), or null. */
export function limitFull(
  ctx: Pick<EngineCtx, 'agents' | 'settings' | 'limits'>,
  slots: Slots,
  row: Pick<RunRow, 'agent_id' | 'provider_connection_id'>,
): HoldReason | null {
  const taskLimit = ctx.agents.get(row.agent_id)?.taskLimit ?? 2;
  if ((slots.agent.get(row.agent_id) ?? 0) >= taskLimit) return 'agent-busy';
  if (slots.global >= ctx.settings.globalLimit()) return 'task-limit';
  const conn = row.provider_connection_id;
  if ((slots.connection.get(conn) ?? 0) >= ctx.limits.maxConcurrentRuns(conn)) return 'task-limit';
  return null;
}
