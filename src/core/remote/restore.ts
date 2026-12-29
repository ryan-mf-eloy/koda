import type Database from 'better-sqlite3';
import type { RestoreSeal } from './ports';

/** A restore must not bring back a device that the user removed (L24 §5.13, L02 §4.4 step 7). */

const hasDevices = (conn: Database.Database): boolean =>
  conn
    .prepare("select 1 from sqlite_schema where type = 'table' and name = 'remote_devices'")
    .get() !== undefined;

/** The ids that stay as they are, or null when nobody can say: then none does. */
function kept(current: Database.Database | null): ReadonlySet<unknown> | null {
  if (!current) return null;
  try {
    if (!hasDevices(current)) return new Set();
    return new Set(
      current.prepare("select id from remote_devices where state <> 'revoked'").pluck().all(),
    );
  } catch {
    return null;
  }
}

function toRevoke(current: Database.Database | null, next: Database.Database): string[] {
  if (!hasDevices(next)) return [];
  const known = kept(current);
  return next
    .prepare<[], string>("select id from remote_devices where state <> 'revoked'")
    .pluck()
    .all()
    .filter((id) => !known?.has(id));
}

export const restoreSeal: RestoreSeal = {
  countRestore: (current, next) => toRevoke(current, next).length,
  sealRestore(current, next, { now, eventId }) {
    if (!hasDevices(next)) return { revoked: 0 };
    const ids = toRevoke(current, next);
    const revoke = next.prepare(
      "update remote_devices set state = 'revoked', revoked_at = ? where id = ?",
    );
    const forget = next.prepare('delete from remote_push_subscriptions where device_id = ?');
    const tell = next.prepare(
      `insert into events (id, name, at, principal, entity_kind, entity_id, audit, payload)
       values (?, 'remote.device_revoked', ?, 'local-desktop', 'device', ?, 1, ?)`,
    );
    for (const id of ids) {
      revoke.run(now, id);
      forget.run(id);
      tell.run(eventId(), now, id, JSON.stringify({ deviceId: id, reason: 'restore' }));
    }
    next.prepare('delete from remote_pairings').run();
    return { revoked: ids.length };
  },
};
