import * as z from 'zod';
import { KodaErrorSchema } from './schemas/error';

/**
 * Main ⇄ Core control channel (L01 §3.6), carried over the utilityProcess `parentPort`. Validated
 * with Zod at both ends. M0 implements the subset needed to boot, attach clients and stop.
 */
export const MainToCoreSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('attachClient'),
    clientId: z.string().min(1).max(64),
    windowId: z.number().int(),
    principal: z.literal('local-desktop'),
  }),
  z.object({ type: z.literal('detachClient'), clientId: z.string().min(1).max(64) }),
  z.object({
    type: z.literal('prepareShutdown'),
    reason: z.enum(['quit', 'update', 'restart', 'os-shutdown']),
    deadlineMs: z.number().int().min(0).max(60_000),
  }),
]);

export const CoreToMainSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('ready'),
    coreEpoch: z.number().int().min(0),
    bootMs: z.number().min(0),
    safeMode: z.boolean(),
  }),
  z.object({ type: z.literal('fatal'), error: KodaErrorSchema }),
]);

export type MainToCore = z.infer<typeof MainToCoreSchema>;
export type CoreToMain = z.infer<typeof CoreToMainSchema>;
