import type { HoldReason } from '@koda/contracts/entities/session';
import type { CancelTimer } from '../../kernel';
import type { WriteTx } from '../../db';
import type { EngineCtx } from '../runs/context';
import type { RunTransitions, Scheduler } from '../runs/ports';
import { NON_TERMINAL_SQL, type RunRow } from '../runs/rows';
import { countSlots, limitFull, take, type Slots } from './slots';

/**
 * The dispatcher of L06 §5.4. Each pass looks at every session's queue head (lowest `queue_ord`
 * among non-terminal runs, §5.3 rule 1) and dispatches it when the per-agent, global and
 * per-connection limits all have a slot, or holds it with the reason of the limit that is full.
 * A held head whose blocking reason has gone is cleared (row 4) or re-held (row 5). A pass runs
 * after every run state change (`poke`) and every 5 s; nothing is dispatched while the kill switch
 * is engaged. Per-host limits (L24b) arrive with remote hosts; until then a host is the local one.
 */

export const PASS_INTERVAL_MS = 5_000;
/** An unattended run waiting longer than this is ordered as attended (§5.4). */
export const UNATTENDED_AGING_MS = 10 * 60_000;

/** Hold reasons the scheduler itself re-evaluates on each pass (row 4/5 `clear`). */
const RECHECKED: ReadonlySet<string> = new Set<HoldReason>([
  'agent-busy',
  'task-limit',
  'channel-limit',
  'credentials',
  'storage',
  'offline',
  'runtime-unavailable',
  'agent-paused',
]);

/** Session heads that may move: `queued`, or `held` for a reason this pass re-evaluates. */
function heads(tx: WriteTx): RunRow[] {
  return tx.conn
    .prepare(
      `select r.* from runs r
         join sessions s on s.id = r.session_id
         join conversations c on c.id = r.conversation_id
        where r.queue_ord = (select min(x.queue_ord) from runs x
                              where x.session_id = r.session_id and x.status in ${NON_TERMINAL_SQL})
          and r.status in ('queued', 'held')
          and (s.copy_state is null or s.copy_state <> 'copying')
          and (r.status = 'held' or c.queue_state = 'open')`,
    )
    .all() as RunRow[];
}

export function orderHeads(rows: RunRow[], now: number): RunRow[] {
  const rank = (row: RunRow) =>
    row.unattended === 0 || now - row.queued_at > UNATTENDED_AGING_MS ? 0 : 1;
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.queued_at - b.queued_at);
}

export function createScheduler(ctx: EngineCtx, transitions: RunTransitions): Scheduler {
  let timer: CancelTimer | undefined;
  let pending: CancelTimer | undefined;
  let running = false;
  let again = false;

  const blocking = (row: RunRow, slots: Slots): HoldReason | null => {
    const agent = ctx.agents.get(row.agent_id);
    if (agent?.state === 'paused') return 'agent-paused';
    const condition =
      ctx.holds?.blocking({
        id: row.id,
        agentId: row.agent_id,
        providerConnectionId: row.provider_connection_id,
      }) ?? null;
    if (condition) return condition;
    return limitFull(ctx, slots, row);
  };

  const once = (): string[] => {
    if (ctx.killSwitch.isEngaged()) return [];
    const started: string[] = [];
    ctx.db.write((tx) => {
      const slots = countSlots(tx);
      for (const row of orderHeads(heads(tx), ctx.clock.now())) {
        if (row.status === 'held' && !RECHECKED.has(row.hold_reason ?? '')) continue;
        const reason = blocking(row, slots);
        if (row.status === 'held') {
          if (reason === row.hold_reason) continue;
          transitions.apply(row.id, 'clear', 'system', reason ? { holdReason: reason } : {}, tx);
        } else {
          transitions.apply(row.id, 'dispatch', 'system', reason ? { holdReason: reason } : {}, tx);
        }
        if (reason === null) {
          take(slots, row);
          started.push(row.id);
        }
      }
      tx.afterCommit(() => {
        for (const id of started) ctx.driver()?.start(id);
      });
    });
    return started;
  };

  const pass = (): string[] => {
    if (running) {
      again = true;
      return [];
    }
    running = true;
    try {
      const started = once();
      while (again) {
        again = false;
        started.push(...once());
      }
      return started;
    } finally {
      running = false;
    }
  };

  const poke = () => {
    if (pending) return;
    pending = ctx.clock.setTimer(0, () => {
      pending = undefined;
      pass();
    });
  };

  const tick = () => {
    timer = ctx.clock.setTimer(PASS_INTERVAL_MS, () => {
      pass();
      tick();
    });
  };

  return {
    pass,
    poke,
    start() {
      if (!timer) tick();
    },
    stop() {
      timer?.();
      timer = undefined;
      pending?.();
      pending = undefined;
    },
  };
}
