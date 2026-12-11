import type { ContractRouterClient } from '@orpc/contract';
import type * as z from 'zod';
import * as feed from './feed';
import * as system from './system';

/**
 * The Koda RPC contract (L00 §4.3, L01 §3.3). Contract-first: the Core implements it
 * (`core/api/router.ts`), clients get their types from it. Renderer code imports **types only**
 * from this folder, so Zod never reaches the renderer bundle.
 */
export const contract = {
  system: { ping: system.ping, info: system.info, boot: system.boot },
  feed: { changes: feed.changes },
};

export type KodaContract = typeof contract;

/** The typed client every transport produces. */
export type KodaClient = ContractRouterClient<KodaContract>;

export type SystemInfo = z.infer<typeof system.SystemInfoSchema>;
export type Hello = z.infer<typeof system.HelloSchema>;
export type ChangeFeedItem = z.infer<typeof feed.ChangeFeedItemSchema>;
export type ChangeOp = z.infer<typeof feed.ChangeOpSchema>;
export type FeedFrame = z.infer<typeof feed.FeedFrameSchema>;

export { ChangeFeedItemSchema, FeedFrameSchema } from './feed';
export { HelloSchema, SystemInfoSchema } from './system';
