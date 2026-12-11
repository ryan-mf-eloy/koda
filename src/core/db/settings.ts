import type { Principal } from '@koda/contracts/principal';
import { KodaError, type Clock } from '../kernel';
import type { ChangeFeed, Db, JsonValue, SettingsRepository } from './ports';

const KEY = /^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9]*)*$/;

/**
 * Workspace settings rows (L02 §2.2 `settings`). Validation of keys and values against the
 * registry is L26's (M1); M0 stores JSON values and writes the `settings` change-feed row in the
 * same transaction.
 */
export function createSettingsRepository(deps: {
  db: Db;
  feed: ChangeFeed;
  clock: Clock;
}): SettingsRepository {
  const { db, feed, clock } = deps;
  const getStmt = db.conn.prepare('select value from settings where key = ?').pluck();
  const allStmt = db.conn.prepare('select key, value from settings order by key');
  const upsert = db.conn.prepare(
    `insert into settings (key, value, updated_at, updated_by) values (?, ?, ?, ?)
     on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at,
     updated_by = excluded.updated_by`,
  );

  return {
    get(key) {
      const raw = getStmt.get(key) as string | undefined;
      return raw === undefined ? undefined : (JSON.parse(raw) as JsonValue);
    },
    all() {
      const rows = allStmt.all() as { key: string; value: string }[];
      return Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value) as JsonValue]));
    },
    set(key: string, value: JsonValue, principal: Principal) {
      if (!KEY.test(key))
        throw new KodaError('core.internal', { detail: `bad settings key ${key}` });
      const changeSeq = db.write((tx) => {
        upsert.run(key, JSON.stringify(value), clock.now(), principal);
        return feed.append(tx, [{ topic: 'settings', entityId: key, op: 'upsert' }]);
      });
      return { value, changeSeq };
    },
  };
}
