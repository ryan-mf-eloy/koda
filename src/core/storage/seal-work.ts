import type Database from 'better-sqlite3';

/**
 * Sealing steps 1, 2 and 5 of L02 §4.4 (restore and import alike; L06 §6.3, AC 55): a replaced
 * database must not boot with live work, or boot recovery would treat it as its own and repeat
 * side effects the source never saw complete (L06 §6.1). In the sealing transaction of
 * `koda.db.next`:
 *
 * 1. every non-terminal run becomes `cancelled` with `error_code = 'data.replaced'`, with a
 *    `run.state_changed` event appended to its session (the payload L06 §3.4 defines);
 * 2. every `pending` approval and agent input is `cancelled` (`resolution_reason = 'run_stopped'`);
 * 5. open `processes` rows are closed, so boot reaps nothing that belongs to the source.
 *
 * The staged database may be at any head this binary knows: each statement runs only when its
 * tables exist (`has`). Written in SQL here because storage never imports the engine.
 */

const NON_TERMINAL =
  "('queued', 'running', 'waiting_approval', 'waiting_input', 'paused', 'held', 'interrupted')";

interface LiveRun {
  id: string;
  session_id: string;
  status: string;
}

export function sealLiveWork(
  conn: Database.Database,
  has: (table: string) => boolean,
  now: number,
): { runs: number } {
  let runs = 0;
  if (has('runs') && has('sessions') && has('session_events')) {
    const live = conn
      .prepare(
        `select id, session_id, status from runs where status in ${NON_TERMINAL} order by queued_at, queue_ord, id`,
      )
      .all() as LiveRun[];
    const seqOf = conn.prepare('select last_seq from sessions where id = ?').pluck();
    const bump = conn.prepare('update sessions set last_seq = ? where id = ?');
    const append = conn.prepare(
      `insert into session_events (session_id, seq, type, v, at, principal, run_id, payload)
       values (?, ?, 'run.state_changed', 1, ?, 'system', ?, ?)`,
    );
    const cancel = conn.prepare(
      `update runs set status = 'cancelled', error_code = 'data.replaced', error_params = null,
         hold_reason = null, hold_until = null, resume_to = null, pause_requested = 0,
         ended_at = ?, updated_at = ? where id = ?`,
    );
    for (const run of live) {
      cancel.run(now, now, run.id);
      const seq = ((seqOf.get(run.session_id) as number | undefined) ?? 0) + 1;
      const payload = {
        runId: run.id,
        from: run.status,
        to: 'cancelled',
        errorCode: 'data.replaced',
      };
      append.run(run.session_id, seq, now, run.id, JSON.stringify(payload));
      bump.run(seq, run.session_id);
    }
    runs = live.length;
  }
  if (has('approvals')) {
    conn
      .prepare(
        `update approvals set state = 'cancelled', resolution_reason = 'run_stopped'
          where state = 'pending'`,
      )
      .run();
  }
  if (has('agent_inputs')) {
    conn.prepare("update agent_inputs set state = 'cancelled' where state = 'pending'").run();
  }
  if (has('processes')) {
    conn.prepare('update processes set ended_at = ? where ended_at is null').run(now);
  }
  return { runs };
}
