import * as z from 'zod';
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
  automationId: idSchema('aut'),
  threadId: component.optional(),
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
