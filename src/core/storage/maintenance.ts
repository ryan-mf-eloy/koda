import type Database from 'better-sqlite3';
import { slowestCursor, type ChangeFeed, type Db } from '../db';

const DAY = 86_400_000;

/** L02 §5.7 retention of the kernel tables (the `jobs` rows are `Jobs.prune`'s). */
export const RETENTION = {
  idempotencyMs: DAY,
  eventsMs: 90 * DAY,
  eventsMaxRows: 1_000_000,
  auditMs: 365 * DAY,
} as const;

/**
 * Daily retention (L02 §5.7): `idempotency_keys` after 24 h; non-audit `events` after 90 days or
 * past the newest 1 000 000 rows, whichever keeps fewer, and never past the slowest durable
 * consumer (L18 §2.4); audit events after 365 days. Returns rows deleted per table.
 */
export function pruneKernelTables(db: Db, now: number): { idempotency: number; events: number } {
  return db.write(({ conn }) => {
    const idempotency = conn
      .prepare('delete from idempotency_keys where created_at < ?')
      .run(now - RETENTION.idempotencyMs).changes;
    const floor = slowestCursor(conn) ?? Number.MAX_SAFE_INTEGER;
    const byAge = conn
      .prepare('delete from events where audit = 0 and at < ? and seq <= ?')
      .run(now - RETENTION.eventsMs, floor).changes;
    const byCount = conn
      .prepare(
        `delete from events where audit = 0 and seq <= ? and seq <= (
           select seq from events where audit = 0 order by seq desc limit 1 offset ?)`,
      )
      .run(floor, RETENTION.eventsMaxRows).changes;
    const audit = conn
      .prepare('delete from events where audit = 1 and at < ?')
      .run(now - RETENTION.auditMs).changes;
    return { idempotency, events: byAge + byCount + audit };
  });
}

/** `feed.prune` (L02 §5.7: 24 h, keep the newest 50 000). */
export function pruneFeed(feed: ChangeFeed): number {
  return feed.prune();
}

export type IntegrityCheck = 'quick_check' | 'integrity_check' | 'foreign_key_check';

/**
 * L02 §5.9 checks on `conn`: `quick_check`, or `integrity_check` + `foreign_key_check` when
 * `full`. Returns the first failing check, or `null`. A corrupt file that cannot even be read
 * counts as failing.
 */
export function checkIntegrity(conn: Database.Database, full: boolean): IntegrityCheck | null {
  try {
    if (!full) return conn.pragma('quick_check', { simple: true }) === 'ok' ? null : 'quick_check';
    if (conn.pragma('integrity_check', { simple: true }) !== 'ok') return 'integrity_check';
    return (conn.pragma('foreign_key_check') as unknown[]).length === 0
      ? null
      : 'foreign_key_check';
  } catch {
    return full ? 'integrity_check' : 'quick_check';
  }
}
