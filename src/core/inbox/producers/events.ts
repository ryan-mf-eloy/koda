import { parseEventPayload, type EventName, type EventPayload } from '@koda/contracts/events';
import type { WriteTx } from '../../db';

/**
 * The stored events the inbox consumers read from `events` (L18 durable consumers, L25 §3.4),
 * each decoded against its catalogue payload; a row that does not decode is skipped.
 */

export const CONSUMED_EVENTS = [
  'integration.account_expired',
  'integration.account_error',
  'mcp.auth_required',
  'mcp.server_failed',
  'mcp.runtime_failed',
  'approval.requested',
  'approval.resolved',
  'approval.expired',
  'run.queued',
  'run.started',
  'run.held',
  'run.waiting',
  'run.resumed',
  'run.paused',
  'run.completed',
  'run.failed',
  'run.cancelled',
  'run.interrupted',
  'step.outcome_unknown',
] as const satisfies readonly EventName[];

export type ConsumedName = (typeof CONSUMED_EVENTS)[number];

export type ConsumedEvent = {
  [N in ConsumedName]: { seq: number; at: number; name: N; payload: EventPayload<N> };
}[ConsumedName];

interface EventRow {
  seq: number;
  name: string;
  at: number;
  principal: string;
  payload: string;
}

const NAMES_SQL = CONSUMED_EVENTS.map((name) => `'${name}'`).join(', ');

/** True when an event the consumers care about follows `cursor` (a read, no transaction). */
export function hasEventsAfter(conn: Pick<WriteTx['conn'], 'prepare'>, cursor: number): boolean {
  return (
    conn
      .prepare(`select 1 from events where seq > ? and name in (${NAMES_SQL}) limit 1`)
      .pluck()
      .get(cursor) === 1
  );
}

/** Events after `cursor` the consumers care about, oldest first. */
export function readEvents(
  tx: WriteTx,
  cursor: number,
  limit: number,
): { events: ConsumedEvent[]; last: number | undefined; full: boolean } {
  const rows = tx.conn
    .prepare(
      `select seq, name, at, principal, payload from events where seq > ? and name in (${NAMES_SQL})
       order by seq limit ?`,
    )
    .all(cursor, limit) as EventRow[];
  const events: ConsumedEvent[] = [];
  for (const row of rows) {
    const name = row.name as ConsumedName;
    let payload: unknown;
    try {
      payload = JSON.parse(row.payload);
    } catch {
      continue;
    }
    const parsed = parseEventPayload(name, payload);
    if (name.startsWith('mcp.') && row.principal !== 'system') continue;
    if (parsed.success) {
      if ('actor' in parsed.data && parsed.data.actor !== row.principal) continue;
      events.push({ seq: row.seq, at: row.at, name, payload: parsed.data } as ConsumedEvent);
    }
  }
  return { events, last: rows.at(-1)?.seq, full: rows.length >= limit };
}

export function eventsHead(tx: Pick<WriteTx, 'conn'>): number {
  return (tx.conn.prepare('select coalesce(max(seq), 0) from events').pluck().get() as number) ?? 0;
}
