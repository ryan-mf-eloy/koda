import * as z from 'zod';
import { idSchema } from '../schemas/ids';

/**
 * Conversations (L06 §2.1, §4.3, §5.10, §9), M1 subset. The view carries the columns of the M1
 * migration `20261214000500_engine_conversations`; `taskId` (M7), `automationId` (M7),
 * `worktreeId` (M6), `hostId` (M10), the active session (M3) and `external_thread_key` (M3) join
 * their owner milestones, compatibly. Timestamps are stored as ms and exposed as ISO-8601 (L00 §4.1).
 */

const IsoTime = z.iso.datetime();

export const ConversationIdSchema = idSchema('cnv');
const AgentId = idSchema('agt');
const MessageId = idSchema('msg');

/** L06 §2.1 `kind`. Only `dm` can be created through the RPC in M1 (`conversation.kind_unsupported`). */
export const ConversationKindSchema = z.enum(['dm', 'channel', 'session']);

/** L06 §4.3. A deleted conversation is a tombstone and is never returned. */
export const ConversationStatusSchema = z.enum(['active', 'finished', 'archived']);

/** L06 §2.1 `title_source`: `derived` = the dm's agent name, `auto` = generated title (M3). */
export const TitleSourceSchema = z.enum(['user', 'auto', 'derived']);

/** L06 §2.1 `origin`. Only internal callers set anything but `user` (port, not RPC). */
export const ConversationOriginSchema = z.enum([
  'user',
  'fork',
  'worker',
  'task',
  'automation',
  'routine',
  'bridge',
  'import',
]);

/** L06 §2.1 `queue_state`; always `open` until runs exist (M3). */
export const QueueStateSchema = z.enum(['open', 'paused_after_failure']);

/** L09 §5.1 mode order: `plan` < `ask` < `auto-edit` < `full-access` (array order is that order). */
export const PERMISSION_MODES = ['plan', 'ask', 'auto-edit', 'full-access'] as const;
export const PermissionModeSchema = z.enum(PERMISSION_MODES);
export type PermissionMode = z.infer<typeof PermissionModeSchema>;

/** Rank in the L09 mode order; a higher rank is a wider mode. */
export function permissionModeRank(mode: PermissionMode): number {
  return PERMISSION_MODES.indexOf(mode);
}

/** L04 §2.6 `EffortLevel`. */
export const EffortLevelSchema = z.enum([
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

/** L04 §2.3 model id `<prv_id>:<slug>` (split at the first colon). */
export const ModelIdSchema = z
  .string()
  .max(256)
  .regex(/^prv_[0-9A-HJKMNP-TV-Z]{26}:.+$/, 'expected <prv_id>:<slug>');

/**
 * L06 §2.1 `auto_compact` with L07 §5.4 semantics: `inherit` (the agent's), `auto`, `off`, or a
 * threshold 0.50–0.95 in steps of 0.05 (stored as the text `0.50`…`0.95`).
 */
export const AutoCompactThresholdSchema = z
  .number()
  .min(0.5)
  .max(0.95)
  .refine((v) => Math.abs(v * 20 - Math.round(v * 20)) < 1e-9, 'threshold step is 0.05');
export const AutoCompactSchema = z.union([
  z.enum(['inherit', 'auto', 'off']),
  AutoCompactThresholdSchema,
]);

export const CONVERSATION_LIMITS = {
  /** L06 §2.1. */
  titleMax: 120,
  /** L06 §2.1 / §5.10. */
  previewMax: 140,
  /** Not set by L06; the sidebar shows it beside the title (see the M1 contract report). */
  tagMax: 64,
  /** L19 §2.1: at most 12 members. */
  maxMembers: 12,
} as const;

export const ConversationTitleSchema = z.string().trim().min(1).max(CONVERSATION_LIMITS.titleMax);
export const ConversationTagSchema = z.string().trim().min(1).max(CONVERSATION_LIMITS.tagMax);

/** L06 §2.1 row as the contract returns it (M1 columns). */
export const ConversationSchema = z.object({
  id: ConversationIdSchema,
  kind: ConversationKindSchema,
  title: z.string().max(CONVERSATION_LIMITS.titleMax),
  titleSource: TitleSourceSchema,
  tag: z.string().max(CONVERSATION_LIMITS.tagMax).nullable(),
  /**
   * Members, lead first. `conversation_members` is L19's (M7); in M1 a dm's only member is its
   * `leadAgentId` (breakdown §2.4), so this is `[leadAgentId]` or `[]`.
   */
  agentIds: z.array(AgentId).max(CONVERSATION_LIMITS.maxMembers),
  leadAgentId: AgentId.nullable(),
  origin: ConversationOriginSchema,
  parentConversationId: ConversationIdSchema.nullable(),
  hidden: z.boolean(),
  /** Composer overrides; null = the lead agent's (L06 §2.1). */
  modelId: ModelIdSchema.nullable(),
  providerConnectionId: idSchema('prv').nullable(),
  effort: EffortLevelSchema.nullable(),
  permissionMode: PermissionModeSchema.nullable(),
  autoCompact: AutoCompactSchema,
  status: ConversationStatusSchema,
  finishedAt: IsoTime.nullable(),
  archivedAt: IsoTime.nullable(),
  pinned: z.boolean(),
  /** Notifications only (L25). */
  muted: z.boolean(),
  queueState: QueueStateSchema,
  /** Projection (L06 §5.10); `''` until the first message (M3). */
  preview: z.string().max(CONVERSATION_LIMITS.previewMax),
  lastMessageId: MessageId.nullable(),
  lastMessageAt: IsoTime.nullable(),
  /** `unread_count` (L06 §5.10). 0 without messages, except the `markUnread` override (≥ 1). */
  unread: z.number().int().min(0),
  createdAt: IsoTime,
  updatedAt: IsoTime,
});

/**
 * A run of the conversation (L06 §3.1 `RunView`). Runs arrive in M3, which replaces this with the
 * full shape; until then the schema admits no value, so `RunView[]` is always `[]`.
 */
export const RunViewSchema = z.never();

/** `conversations.get`: the conversation and its non-terminal runs (L06 §3.1). */
export const ConversationDetailSchema = z.object({
  conversation: ConversationSchema,
  runs: z.array(RunViewSchema),
});

/** `{ unread }` of `markRead` / `markUnread` (L06 §3.2). */
export const UnreadSchema = z.object({ unread: z.number().int().min(0) });

export type ConversationKind = z.infer<typeof ConversationKindSchema>;
export type ConversationStatus = z.infer<typeof ConversationStatusSchema>;
export type ConversationOrigin = z.infer<typeof ConversationOriginSchema>;
export type TitleSource = z.infer<typeof TitleSourceSchema>;
export type QueueState = z.infer<typeof QueueStateSchema>;
export type EffortLevel = z.infer<typeof EffortLevelSchema>;
export type AutoCompact = z.infer<typeof AutoCompactSchema>;
export type Conversation = z.infer<typeof ConversationSchema>;
export type RunView = z.infer<typeof RunViewSchema>;
export type ConversationDetail = z.infer<typeof ConversationDetailSchema>;
