import { oc } from '@orpc/contract';
import * as z from 'zod';

const IsoTime = z.iso.datetime();

/** Liveness and round-trip check. */
export const ping = oc
  .input(z.strictObject({ nonce: z.string().max(64).optional() }))
  .output(z.object({ ok: z.literal(true), nonce: z.string().optional(), at: IsoTime }));

/** L01 §3.3 `system.info` (local-only). */
export const SystemInfoSchema = z.object({
  coreVersion: z.string(),
  contractVersion: z.string(),
  dataDir: z.string(),
  /** Id of the newest applied migration; null on a database with none. */
  schemaHead: z.string().nullable(),
  platform: z.string(),
  node: z.string(),
  electron: z.string().optional(),
  safeMode: z.boolean(),
});

export const info = oc.input(z.strictObject({})).output(SystemInfoSchema);

/** L01 §3.3 `system.hello` output; returned inside `system.boot`. */
export const HelloSchema = z.object({
  contractVersion: z.string(),
  coreVersion: z.string(),
  instanceId: z.string(),
  coreEpoch: z.number().int().min(0),
  changeSeqHead: z.number().int().min(0),
  capabilities: z.array(z.string()),
  safeMode: z.boolean(),
  principal: z.string(),
});

/**
 * L01 §3.3 `system.boot`. M0 returns `hello` only; `settings`, `onboarding`, `status`, `profile`
 * and `sidebar` are added (as output fields, compatibly) when their modules exist.
 */
export const boot = oc.input(z.strictObject({})).output(z.object({ hello: HelloSchema }));
