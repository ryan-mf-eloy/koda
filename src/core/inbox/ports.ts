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

/** Which unread items a resolution closes (L25 §4.1). */
export type InboxMatch =
  | { approvalId: string }
  | { reconnectHref: string }
  | { needsYouKey: string }
  /** Form items of a run: `coalesce_key` `input:<run>:<waitSeq>`. */
  | { formsOfRun: string };

/** The write port that closes items when the thing they ask about is gone (L25 §4.1). */
export interface InboxResolver {
  /**
   * Marks the matching unread items (snoozed too) read in `tx`; a `decision` gets
   * `resolved_option_id = resolution` (the answer, `expired`, `closed`). Returns the ids closed.
   */
  resolve(match: InboxMatch, resolution: string, tx: WriteTx): string[];
}

export type InboxListInput = z.output<typeof InboxListInputSchema>;

/** The `inbox.*` handlers' facade. */
export interface InboxService extends InboxWriter, InboxResolver {
  list(input: InboxListInput): { items: InboxItem[]; nextCursor: string | null };
  counts(): InboxCounts;
  latest(count: number | undefined): InboxItem[];
  markRead(ids: readonly string[], read: boolean): CommandResult<{ ok: true }>;
  markAllRead(filter: InboxFilter): CommandResult<{ ok: true }>;
  snooze(id: string, until: string | undefined): CommandResult<{ until: string }>;
  unsnooze(id: string): CommandResult<{ ok: true }>;
  /**
   * Switches `needs-you` filtering and counting to the projection (L25 §5.4, §5.7), once the
   * `needs_you` consumer runs (M3). Until then the M1 definition (unread decisions and reviews).
   */
  attachNeedsYou(): void;
  /** Arms the wake-up of snoozed items (a feed row when one wakes). */
  start(): void;
  stop(): void;
}

/** Bus-only events of the inbox (L25 §3.4). */
export interface InboxEvents {
  emit<N extends 'inbox.changed' | 'inbox.item_created'>(name: N, payload: EventPayload<N>): void;
}
