import { eventIterator, oc } from '@orpc/contract';
import * as z from 'zod';

export const ChangeOpSchema = z.enum(['upsert', 'delete', 'invalidate']);

/** L01 §3.4 change-feed item. */
export const ChangeFeedItemSchema = z.object({
  seq: z.number().int().min(1),
  topic: z.string(),
  entityId: z.string().nullable(),
  op: ChangeOpSchema,
});

/**
 * L01 §3.4 frames used by `feed.changes`. `items` carries a batch and the resume cursor; `resync`
 * means the cursor is no longer held: refetch, then subscribe again with `after: head`.
 */
export const FeedFrameSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('items'),
    items: z.array(ChangeFeedItemSchema),
    cursor: z.number().int().min(0),
  }),
  z.object({ type: z.literal('resync'), head: z.number().int().min(0) }),
]);

/** L01 §3.3 `feed.changes`. The `topics` filter of L01 is not in M0 (all topics are sent). */
export const changes = oc
  .input(z.strictObject({ after: z.number().int().min(0) }))
  .output(eventIterator(FeedFrameSchema));
