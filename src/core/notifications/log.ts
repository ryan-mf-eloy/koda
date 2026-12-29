import type { Db, WriteTx } from '../db';
import type { SuppressReason } from './decide';

export type LogState = 'shown' | 'suppressed' | 'failed';

export interface LogEntry {
  state: LogState;
  at: number;
}

/** `notification_log` for the desktop (`target = 'os'`, L25 §2.3): one row per item. */
export function createNotificationLog(db: Db) {
  const get = db.conn.prepare<[string], LogEntry>(
    "select state, at from notification_log where inbox_item_id = ? and target = 'os'",
  );
  const put = db.conn.prepare(
    `insert or replace into notification_log (inbox_item_id, target, state, reason, at)
     select id, 'os', ?, ?, ? from inbox_items where id = ?`,
  );
  return {
    get: (itemId: string) => get.get(itemId),
    put(
      _tx: WriteTx,
      itemId: string,
      state: LogState,
      reason: SuppressReason | 'os-denied' | null,
      at: number,
    ): void {
      put.run(state, reason, at, itemId);
    },
  };
}

export type NotificationLog = ReturnType<typeof createNotificationLog>;
