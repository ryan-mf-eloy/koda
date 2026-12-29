import * as z from 'zod';
import { AccountIdSchema } from './integrations';
import { secretFieldRegistry } from './vault';

/** People paired with a Telegram, Discord or WhatsApp account (L18 §2.3, §3, §5.14). */

export const BRIDGE_LIMITS = {
  pairings: 20,
  labelMax: 80,
  hourly: { min: 1, max: 300, default: 30 },
  queue: { min: 1, max: 20, default: 5 },
} as const;

const IsoTime = z.iso.datetime();
/** The vendor's id of a person. */
export const ExternalUserIdSchema = z.string().min(1).max(128);

export const BridgeDropReasonSchema = z.enum([
  'unpaired',
  'kill-switch',
  'rate',
  'agent-archived',
  'audience',
]);

export const BridgePairingSchema = z.strictObject({
  externalUserId: ExternalUserIdSchema,
  label: z.string().max(BRIDGE_LIMITS.labelMax),
  isOwner: z.boolean(),
  pairedAt: IsoTime,
});

export const BridgeSettingsSchema = z.strictObject({
  accountId: AccountIdSchema,
  transcribeVoice: z.boolean(),
  senderHourlyLimit: z.int().min(BRIDGE_LIMITS.hourly.min).max(BRIDGE_LIMITS.hourly.max),
  senderQueueLimit: z.int().min(BRIDGE_LIMITS.queue.min).max(BRIDGE_LIMITS.queue.max),
});

/** `bridge.pairings`: who is paired, what was dropped and the settings the drawer edits. */
export const BridgePairingsSchema = z.strictObject({
  pairings: z.array(BridgePairingSchema).max(BRIDGE_LIMITS.pairings),
  dropped: z.partialRecord(BridgeDropReasonSchema, z.int().min(0)),
  settings: BridgeSettingsSchema,
});

/** A one-time code. It pairs whoever sends it, so it is treated like a secret. */
export const PairingCodeSchema = z
  .string()
  .min(4)
  .max(64)
  .register(secretFieldRegistry, { secret: 'value' });

export const BridgePairingCodeSchema = z.strictObject({
  code: PairingCodeSchema,
  expiresAt: IsoTime,
  /** The agent does not answer this person until its audience is widened (§5.14 rule 2). */
  hint: z.literal('audience').optional(),
});

export type BridgeDropReason = z.infer<typeof BridgeDropReasonSchema>;
export type BridgePairing = z.infer<typeof BridgePairingSchema>;
export type BridgePairings = z.infer<typeof BridgePairingsSchema>;
export type BridgeSettings = z.infer<typeof BridgeSettingsSchema>;
export type BridgePairingCode = z.infer<typeof BridgePairingCodeSchema>;
