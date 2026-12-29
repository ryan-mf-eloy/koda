import * as z from 'zod';
import type { Id } from '@koda/contracts/ids';
import type { Principal } from '@koda/contracts/principal';
import { idSchema } from '@koda/contracts/schemas/ids';
import { SEND_LIMITS } from '@koda/contracts/rpc/sessions';
import { KodaError } from '../../kernel';

const component = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[^:\s\p{Cc}]+$/u);
const common = {
  deliveryId: z.string().min(1).max(512).regex(/^\S+$/u),
  conversationId: idSchema('cnv').optional(),
  text: z
    .string()
    .max(SEND_LIMITS.textMax)
    .refine((text) => text.trim().length > 0),
};
/** Who started an automation run (L18 §5.9). A webhook principal names the automation it reached. */
const starter = z.custom<Principal>(
  (value) =>
    typeof value === 'string' &&
    /^(?:system|local-desktop|device:dev_\w+|agent:agt_\w+|webhook:(?:aut|rtn)_\w+)$/u.test(value),
);
const bridge = z.strictObject({
  ...common,
  kind: z.literal('bridge'),
  accountId: idSchema('acc'),
  chatId: component,
  senderId: component,
  senderName: z.string().trim().min(1).max(256),
  group: z.boolean(),
});
const automation = z.strictObject({
  ...common,
  kind: z.literal('automation'),
  automationId: z.union([idSchema('aut'), idSchema('rtn')]),
  automationRunId: idSchema('arn'),
  /** The outside thread or sender, as the automation module names it (L18 §5.8). */
  threadId: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[^\s\p{Cc}]+$/u)
    .optional(),
  principal: starter,
  chainDepth: z.int().min(0),
});
const delivery = z.discriminatedUnion('kind', [bridge, automation]);
export type ExternalDelivery = z.infer<typeof delivery>;
export type BridgeUpdate = z.infer<typeof bridge>;

export interface ExternalAuthority {
  /** Resolve against the current trusted registry. Null denotes an unpaired sender. */
  resolve(
    input: Readonly<ExternalDelivery>,
  ): { agentId: string; owner: boolean; allowed: boolean } | null;
}

/** Reasons of `bridge_drops` that the engine decides (L18 §2.3). `rate` is the bridge's own. */
export type DeliveryDrop = 'unpaired' | 'audience' | 'agent-archived' | 'kill-switch';

export type DeliveryResult =
  | {
      status: 'queued' | 'duplicate';
      conversationId: Id<'cnv'>;
      runId: Id<'run'>;
      messageId: Id<'msg'>;
    }
  | { status: 'dropped'; reason: DeliveryDrop };

export function parseDelivery(input: ExternalDelivery) {
  const parsed = delivery.safeParse(input);
  if (!parsed.success) throw new KodaError('rpc.invalid_input');
  return Object.freeze(parsed.data);
}

const bridgeParts = z.tuple([bridge.shape.accountId, component, component]);

export function bridgeThread(key: string) {
  const parsed = bridgeParts.safeParse(key.split(':'));
  if (!parsed.success) return null;
  const [accountId, chatId, senderId] = parsed.data;
  return { accountId, chatId, senderId };
}

export function threadKey(input: ExternalDelivery) {
  if (input.kind === 'bridge') return [input.accountId, input.chatId, input.senderId].join(':');
  return ['aut', input.automationId, ...(input.threadId ? [input.threadId] : [])].join(':');
}
