import type { InboxKind, NotificationKind } from '@koda/contracts/entities/inbox';
import type { BridgeParams } from '@koda/contracts/host-bridge';
import type { ChangeFeed, Db } from '../db';
import type { NoticeSource } from '../inbox';
import type { Clock, Logger } from '../kernel';

/** One OS notification, as main draws it (L25 §5.9). */
export type SystemNotification = BridgeParams<'notify.show'>;

/**
 * What the desktop does for this module. Absent when no desktop is attached: nothing is shown and
 * nothing is logged, because nobody decided against it.
 */
export interface NotificationHost {
  /** Rejects with `core.no_host` when the system refuses to show notifications (R4263). */
  show(notification: SystemNotification): Promise<unknown>;
  withdraw(id: string): Promise<unknown>;
  badge(count: number): Promise<unknown>;
}

export interface QuietHours {
  enabled: boolean;
  /** `HH:mm` in the workspace's time zone. `from = to` is the whole day. */
  from: string;
  to: string;
}

/** The `notifications.*` settings in force (L25 §5.8). */
export interface NotificationSettings extends Record<NotificationKind, boolean> {
  sounds: boolean;
  badge: boolean;
  doNotDisturb: QuietHours;
  idleSeconds: number;
  /** An IANA zone, already resolved from `auto`. */
  timezone: string;
}

export interface NotificationsDeps {
  db: Db;
  feed: ChangeFeed;
  clock: Clock;
  logger: Logger;
  host: NotificationHost | undefined;
  inbox: NoticeSource;
  settings(): NotificationSettings;
  /** `needsYou.count` (L25 §5.12). */
  needsYou(): number;
}

/** What the decision knows about an item. */
export interface NoticeSubject {
  kind: InboxKind;
  href: string;
}
