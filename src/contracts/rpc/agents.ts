import { oc } from '@orpc/contract';
import * as z from 'zod';
import {
  AGENT_LIMITS,
  AGENT_PERMISSION_MODES,
  AUDIENCES,
  AgentActivitySchema,
  AgentDraftSchema,
  AgentIdSchema,
  AgentNameSchema,
  AgentPatchSchema,
  AgentSchema,
  AgentSummarySchema,
  AgentTemplateSchema,
  CreationFormSchema,
  CreationStepSchema,
  DraftIdSchema,
  EXTERNAL_MEMORY_LEVELS,
  InstructionVersionSchema,
  StarterAgentSchema,
  StarterIdSchema,
  StepErrorsSchema,
  TOOL_ACCESS_LEVELS,
  TemplateIdSchema,
  TemplateNameSchema,
  type AgentPatch,
  type AgentPermissions,
  type AgentToolGrantSchema,
} from '../entities/agent';
import {
  defineAccessFor,
  defineTopics,
  type ProcedureAccess,
  type ProcedureMeta,
} from '../meta';
import { idSchema } from '../schemas/ids';
import { entityTopic } from '../topics';
import {
  CursorSchema,
  IdempotencyKeySchema,
  OkSchema,
  commandInput,
  commandResult,
  page,
} from './common';

/**
 * `agents.*`, the M1 subset of L10 §3 (23 procedures), plus L10's two `onboarding.*` procedures
 * (§3.1, §3.2, §5.10) exported separately for the coordinator to merge under `onboarding`.
 * Deferred: `agents.live` (M3, fed by runs), `agents.storage` (M4), `agents.export`,
 * `agents.importStage/importCommit/importDiscard` (M4). Error codes in the comments are L10's;
 * every procedure may also fail with the L01 transport codes (`rpc.invalid_input`,
 * `rpc.forbidden`, …).
 */

const ById = { id: AgentIdSchema };
const NoInput = z.strictObject({});

export const AGENT_LIST_LIMITS = { default: 200, max: 200 } as const;
export const ACTIVITY_LIST_LIMITS = { default: 50, max: 100 } as const;

// ---------------------------------------------------------------------------------------------
// Queries (§3.1)

/**
 * `agents.list`. `active` = every non-archived agent (`active` and `paused`); `archived` = the
 * archived ones (Settings → Agents). Ordered by `sort_key` — errors: none.
 */
export const ListInputSchema = z.strictObject({
  state: z.enum(['active', 'archived']).default('active'),
  cursor: CursorSchema.optional(),
  limit: z.number().int().min(1).max(AGENT_LIST_LIMITS.max).default(AGENT_LIST_LIMITS.default),
});
export const list = oc.input(ListInputSchema).output(page(AgentSummarySchema, AGENT_LIST_LIMITS.max));

/** `agents.get` — errors: `agent.not_found`. */
export const get = oc.input(z.strictObject(ById)).output(AgentSchema);

/** `agents.activity`, newest first — errors: `agent.not_found`. */
export const ActivityInputSchema = z.strictObject({
  ...ById,
  cursor: CursorSchema.optional(),
  limit: z.number().int().min(1).max(ACTIVITY_LIST_LIMITS.max).default(ACTIVITY_LIST_LIMITS.default),
});
export const activity = oc
  .input(ActivityInputSchema)
  .output(page(AgentActivitySchema, ACTIVITY_LIST_LIMITS.max));

/** `agents.instructionVersions`, newest first (≤ 50 newest + version 1) — errors: `agent.not_found`. */
export const instructionVersions = oc
  .input(z.strictObject(ById))
  .output(z.array(InstructionVersionSchema).max(AGENT_LIMITS.instructionVersionsMax));

/** `agents.templates`: non-deleted templates, newest first (≤ 200) — errors: none. */
export const templates = oc
  .input(NoInput)
  .output(z.array(AgentTemplateSchema).max(AGENT_LIMITS.templatesMax));

/**
 * `agents.validate`: §5.1 for one step or all of them; `ignoreId` leaves that agent's name out of
 * the uniqueness check — errors: none.
 */
export const ValidateInputSchema = z.strictObject({
  step: z.union([CreationStepSchema, z.literal('all')]),
  form: CreationFormSchema,
  ignoreId: AgentIdSchema.optional(),
});
export const validate = oc
  .input(ValidateInputSchema)
  .output(z.object({ errors: StepErrorsSchema }));

/** `agents.draft`: this client's open draft, or null (§4.2) — errors: none. */
export const draft = oc.input(NoInput).output(AgentDraftSchema.nullable());

// ---------------------------------------------------------------------------------------------
// Commands (§3.2)

const AgentResult = commandResult(AgentSchema);
const OkResult = commandResult(OkSchema);
const TemplateResult = commandResult(AgentTemplateSchema);

/** `agents.saveDraft`: upserts this client's one open draft — errors: `agent.invalid` (shape). */
export const SaveDraftInputSchema = commandInput({
  id: DraftIdSchema.optional(),
  step: CreationStepSchema,
  form: CreationFormSchema,
});
export const saveDraft = oc
  .input(SaveDraftInputSchema)
  .output(commandResult(z.object({ id: DraftIdSchema })));

/** `agents.discardDraft` — errors: none (an unknown id is a no-op). */
export const discardDraft = oc
  .input(commandInput({ id: DraftIdSchema }))
  .output(OkResult);

/**
 * `agents.create` (§5.2). A replayed `idempotencyKey` returns the first result — errors:
 * `agent.invalid` (params carry the `StepErrors`), `agent.name_taken`, `agent.limit_reached`,
 * `template.name_taken`, `vault.locked` (covered columns above the defaults while locked, §2).
 */
export const CreateInputSchema = commandInput({
  form: CreationFormSchema,
  draftId: DraftIdSchema.optional(),
  saveAsTemplate: z.strictObject({ name: TemplateNameSchema }).optional(),
});
export const create = oc.input(CreateInputSchema).output(AgentResult);

/**
 * `agents.update` (§3.2): one transaction; `instructions` makes a new version only when the text
 * changed — errors: `agent.not_found`, `db.conflict` (stale `rev`), `agent.invalid`,
 * `agent.name_taken`, `storage.invalid_dir`, `folder.untrusted`, `rpc.forbidden`, `vault.locked`.
 */
export const UpdateInputSchema = commandInput({
  ...ById,
  rev: z.number().int().min(1),
  patch: AgentPatchSchema,
});
export type UpdateInput = z.infer<typeof UpdateInputSchema>;
export const update = oc.input(UpdateInputSchema).output(AgentResult);

/** `agents.restoreInstructions` — errors: `agent.not_found`, `agent.version_not_found`. */
export const restoreInstructions = oc
  .input(commandInput({ ...ById, version: z.number().int().min(1) }))
  .output(AgentResult);

/** `agents.duplicate` (§5.3) — errors: `agent.not_found`, `agent.limit_reached`, `vault.locked`. */
export const duplicate = oc
  .input(commandInput({ ...ById, name: AgentNameSchema.optional() }))
  .output(AgentResult);

/** `agents.pause` / `agents.resume` (§4.1) — errors: `agent.not_found`, `agent.invalid_transition`. */
export const pause = oc.input(commandInput(ById)).output(AgentResult);
export const resume = oc.input(commandInput(ById)).output(AgentResult);

/**
 * `agents.archive` (§4.1; `cancelRuns` goes through the run port, a no-op in M1) — errors:
 * `agent.not_found`, `agent.invalid_transition`, `agent.busy`, `agent.is_lead`.
 */
export const archive = oc
  .input(commandInput({ ...ById, cancelRuns: z.boolean().optional() }))
  .output(AgentResult);

/** `agents.unarchive` — errors: `agent.not_found`, `agent.limit_reached`, `agent.invalid_transition`. */
export const unarchive = oc.input(commandInput(ById)).output(AgentResult);

/**
 * `agents.delete` (§5.4): `confirmName` is compared after trim, case-sensitive — errors:
 * `agent.confirm_mismatch`, `agent.not_found`, `agent.is_lead`.
 */
export const del = oc
  .input(commandInput({ ...ById, confirmName: z.string().max(256) }))
  .output(OkResult);

/** `agents.reorder`: the new team order of non-archived agents — errors: `agent.invalid`. */
export const reorder = oc
  .input(
    commandInput({
      ids: z.array(AgentIdSchema).min(1).max(AGENT_LIMITS.workspaceActiveMax),
    }),
  )
  .output(OkResult);

/** `agents.saveTemplate` (§5.8) — errors: `template.limit_reached`, `template.name_taken`, `agent.not_found`. */
export const SaveTemplateInputSchema = commandInput({
  source: z.union([
    z.strictObject({ agentId: AgentIdSchema }),
    z.strictObject({ form: CreationFormSchema }),
  ]),
  name: TemplateNameSchema,
});
export const saveTemplate = oc.input(SaveTemplateInputSchema).output(TemplateResult);

/** `agents.renameTemplate` — errors: `template.not_found`, `template.name_taken`. */
export const renameTemplate = oc
  .input(commandInput({ id: TemplateIdSchema, name: TemplateNameSchema }))
  .output(TemplateResult);

/** `agents.deleteTemplate` (soft delete) — errors: `template.not_found`. */
export const deleteTemplate = oc.input(commandInput({ id: TemplateIdSchema })).output(OkResult);

/** `agents.restoreTemplate` (within 24 h) — errors: `template.not_found`. */
export const restoreTemplate = oc.input(commandInput({ id: TemplateIdSchema })).output(OkResult);

export const agentsContract = {
  list,
  get,
  activity,
  instructionVersions,
  templates,
  validate,
  draft,
  saveDraft,
  discardDraft,
  create,
  update,
  restoreInstructions,
  duplicate,
  pause,
  resume,
  archive,
  unarchive,
  delete: del,
  reorder,
  saveTemplate,
  renameTemplate,
  deleteTemplate,
  restoreTemplate,
};

// ---------------------------------------------------------------------------------------------
// onboarding.* owned by L10 (§3.1, §3.2, §5.10)

/** `onboarding.starterTeam`: the six bundled starters — errors: none. */
export const starterTeam = oc.input(NoInput).output(z.array(StarterAgentSchema).max(6));

/**
 * `onboarding.createTeam`: names and roles already translated by the renderer. The
 * `idempotencyKey` is required: it names the onboarding run (`onboarding_created_agents`), and a
 * repeat in the same run archives deselected starters. Result in starter order — errors:
 * `agent.invalid`, `agent.name_taken`.
 */
export const CreateTeamInputSchema = commandInput({
  starters: z
    .array(z.strictObject({ id: StarterIdSchema, name: AgentNameSchema, role: z.string().max(256).refine((s) => {
      const n = s.trim().length;
      return n >= 1 && n <= AGENT_LIMITS.roleMax;
    }) }))
    .min(1)
    .max(6)
    .refine((list) => new Set(list.map((s) => s.id)).size === list.length, 'duplicate starter'),
  providerId: idSchema('prv').optional(),
  modelId: z.string().min(1).max(128).optional(),
}).extend({ idempotencyKey: IdempotencyKeySchema });
export const createTeam = oc
  .input(CreateTeamInputSchema)
  .output(commandResult(z.array(AgentSchema).max(6)));

export const onboardingTeamContract = { starterTeam, createTeam };

// ---------------------------------------------------------------------------------------------
// accessFor of agents.update (§3.2; L09 §3.2 widening paragraph; L04 §5.9 crossing)

type ToolGrant = z.infer<typeof AgentToolGrantSchema>;

/**
 * What the agents module's `loadForAccess(input)` supplies for `agents.update`: the stored
 * covered values and grants, and whether going from the stored model/credential to the patched
 * ones is a crossing hop by L04 §5.9 (computed by the owner with L04's port; `false` when the
 * patch changes neither, and always `false` in M1, before L04 exists).
 */
export interface AgentAccessRow {
  permissions: AgentPermissions;
  fallbackAllowCrossing: boolean;
  tools: readonly ToolGrant[];
  modelChangeCrosses: boolean;
}

const rank = <T extends string>(order: readonly T[], value: T): number => order.indexOf(value);
const LETTER_RANK = { A: 1, N: 2 } as const;

function widensTools(patch: readonly ToolGrant[], stored: readonly ToolGrant[]): boolean {
  return patch.some((next) => {
    const prev = stored.find((g) => g.integrationId === next.integrationId) ?? {
      access: 'off' as const,
      requiresApproval: true,
    };
    if (rank(TOOL_ACCESS_LEVELS, next.access) > rank(TOOL_ACCESS_LEVELS, prev.access)) return true;
    return next.access !== 'off' && prev.requiresApproval && !next.requiresApproval;
  });
}

function widensRuntimeAcks(
  patch: NonNullable<AgentPatch['externalRuntimeAcks']>,
  stored: AgentPermissions['externalRuntimeAcks'],
): boolean {
  return patch.some((entry) =>
    entry.rows.some((row) => {
      const prev = stored
        .find((s) => s.runtime === entry.runtime && s.targetKey === entry.targetKey)
        ?.rows.find((r) => r.key === row.key);
      return LETTER_RANK[row.letter] > (prev ? LETTER_RANK[prev.letter] : 0);
    }),
  );
}

/** True when the patch widens access (local-only, L09 §3.2, §3.2 here). */
export function isWideningPatch(patch: AgentPatch, stored: AgentAccessRow): boolean {
  const p = patch.permissions ?? {};
  const s = stored.permissions;
  if (p.mode && rank(AGENT_PERMISSION_MODES, p.mode) > rank(AGENT_PERMISSION_MODES, s.mode))
    return true;
  if (p.canSendMessages && !s.canSendMessages) return true;
  if (p.canSpendMoney && !s.canSpendMoney) return true;
  if (p.canDeleteFiles && !s.canDeleteFiles) return true;
  if (p.canPublish && !s.canPublish) return true;
  if (p.audience && rank(AUDIENCES, p.audience) > rank(AUDIENCES, s.audience)) return true;
  if (
    p.externalMemory &&
    rank(EXTERNAL_MEMORY_LEVELS, p.externalMemory) > rank(EXTERNAL_MEMORY_LEVELS, s.externalMemory)
  )
    return true;
  if (p.externalKnowledge && !s.externalKnowledge) return true;
  if (patch.fallbackAllowCrossing && !stored.fallbackAllowCrossing) return true;
  if (patch.tools && widensTools(patch.tools, stored.tools)) return true;
  if (patch.externalRuntimeAcks && widensRuntimeAcks(patch.externalRuntimeAcks, s.externalRuntimeAcks))
    return true;
  return false;
}

/** True when the patch needs a `remote_call` approval (§3.2): folders, browser profile, limits. */
export function isSensitivePatch(patch: AgentPatch, stored: AgentAccessRow): boolean {
  const st = patch.storage ?? {};
  if (
    st.extraDirs !== undefined ||
    st.restrictToOutputDir !== undefined ||
    st.outputDir !== undefined ||
    st.limitBytes !== undefined
  )
    return true;
  if (patch.permissions?.browserProfile !== undefined) return true;
  if (patch.limits && Object.keys(patch.limits).length > 0) return true;
  const touchesModel =
    patch.providerId !== undefined || patch.modelId !== undefined || patch.credentialId !== undefined;
  return touchesModel && stored.modelChangeCrosses;
}

/** `accessFor` of `agents.update`. Without a stored row it fails closed (`local-only`). */
export function agentUpdateAccess(
  input: Pick<UpdateInput, 'patch'>,
  stored: AgentAccessRow | undefined,
): ProcedureAccess {
  if (!stored) return 'local-only';
  if (isWideningPatch(input.patch, stored)) return 'local-only';
  if (isSensitivePatch(input.patch, stored)) return 'remote-with-approval';
  return 'remote-allowed';
}

// ---------------------------------------------------------------------------------------------
// Metadata (L01 §3.2)

const SINCE = '0.2';
/** Inputs that are a few ids and short strings. */
const SMALL_INPUT = 4_096;
const agentTopics = defineTopics<{ id: string }>(({ id }) => [entityTopic('agent', id)]);

export const agentsMeta = {
  'agents.list': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: SINCE,
    topics: () => ['agents'],
  },
  'agents.get': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: SINCE,
    topics: agentTopics,
  },
  'agents.activity': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: SINCE,
    topics: agentTopics,
  },
  'agents.instructionVersions': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: SINCE,
    topics: agentTopics,
  },
  'agents.templates': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: SINCE,
    topics: () => ['templates'],
  },
  /** Depends on the other agents' names (uniqueness). */
  'agents.validate': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: SINCE,
    topics: () => ['agents'],
  },
  /** Drafts are per client and publish no topic. */
  'agents.draft': { kind: 'query', access: 'remote-allowed', scope: 'read', since: SINCE },
  /** One open draft per client: saving the same form again changes nothing. */
  'agents.saveDraft': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    idempotent: true,
  },
  'agents.discardDraft': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    idempotent: true,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.create': {
    kind: 'command',
    access: 'remote-with-approval',
    scope: 'manage',
    since: SINCE,
  },
  'agents.update': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    accessFor: defineAccessFor<UpdateInput, AgentAccessRow | undefined>((input, stored) =>
      agentUpdateAccess(input, stored),
    ),
  },
  'agents.restoreInstructions': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.duplicate': {
    kind: 'command',
    access: 'remote-with-approval',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.pause': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.resume': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.archive': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.unarchive': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  /** Local-only and requires the exact name (§7). */
  'agents.delete': {
    kind: 'command',
    access: 'local-only',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  /** Setting the same order twice changes nothing. */
  'agents.reorder': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    idempotent: true,
    maxInputBytes: 16_384,
  },
  'agents.saveTemplate': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
  },
  'agents.renameTemplate': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.deleteTemplate': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
  'agents.restoreTemplate': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'manage',
    since: SINCE,
    maxInputBytes: SMALL_INPUT,
  },
} as const satisfies Record<`agents.${keyof typeof agentsContract}`, ProcedureMeta>;

/** Metadata of `onboardingTeamContract`, keyed by its final paths under `onboarding`. */
export const onboardingTeamMeta = {
  'onboarding.starterTeam': { kind: 'query', access: 'local-only', since: SINCE },
  /** Idempotent per onboarding run (its required `idempotencyKey`, §5.10). */
  'onboarding.createTeam': { kind: 'command', access: 'local-only', since: SINCE },
} as const satisfies Record<`onboarding.${keyof typeof onboardingTeamContract}`, ProcedureMeta>;
