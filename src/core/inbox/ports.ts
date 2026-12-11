import type * as z from 'zod';
import type { InboxCounts, InboxFilter, InboxItem } from '@koda/contracts/entities/inbox';
import type { EventPayload } from '@koda/contracts/events';
import type { InboxListInputSchema } from '@koda/contracts/rpc/search';
import type { CommandResult, WriteTx } from '../db';
import type { NewInboxItem } from './item-input';

/**
 * Ports of the inbox (L25 §2.2, §3, §4.1, §5.4–§5.7). M1 is the shell: the table, the seven
 * procedures and the write port; no event produces items until M7 (inbox consumer, needs-you
 * projection, notifications).
 */

export type { NewInboxItem } from './item-input';

/** The write port M7's producers use (the `inbox` consumer). Keys, never sentences (AC 17). */
export interface InboxWriter {
  /**
   * Inserts an unread item, or coalesces it into the unread, awake item with the same
   * `coalesceKey` (L25 §5.5: `count + 1`, `at`, body, detail and `event_seq` updated). Writes in
   * `tx` when given.
   */
  add(item: NewInboxItem, tx?: WriteTx): { id: string; coalesced: boolean };
}

export type InboxListInput = z.output<typeof InboxListInputSchema>;

/** The `inbox.*` handlers' facade. */
export interface InboxService extends InboxWriter {
  list(input: InboxListInput): { items: InboxItem[]; nextCursor: string | null };
  counts(): InboxCounts;
  latest(count: number | undefined): InboxItem[];
  markRead(ids: readonly string[], read: boolean): CommandResult<{ ok: true }>;
  markAllRead(filter: InboxFilter): CommandResult<{ ok: true }>;
  snooze(id: string, until: string | undefined): CommandResult<{ until: string }>;
  unsnooze(id: string): CommandResult<{ ok: true }>;
  /** Arms the wake-up of snoozed items (a feed row when one wakes). */
  start(): void;
  stop(): void;
}

/** Bus-only events of the inbox (L25 §3.4). */
export interface InboxEvents {
  emit<N extends 'inbox.changed' | 'inbox.item_created'>(name: N, payload: EventPayload<N>): void;
}
