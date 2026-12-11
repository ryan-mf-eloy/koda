import * as z from 'zod';
import { idSchema } from '../schemas/ids';
import { KeyTextSchema } from '../text';

/**
 * Agents (L10 §2, §3, §5.1, §11), M1 subset. Timestamps are stored as ms and exposed as ISO-8601
 * (L00 §4.1). The collections of the full `Agent` view (`memory` L11, `knowledge` L13, `skills`
 * L12, `routines` L18, `artifacts` L14) and `stats` (L21) join with their owners, compatibly;
 * until then `counts` reports 0 for them. Run-derived fields (`mood`, `activity`, `workingCount`,
 * `contextUsage`) are computed from no runs in M1 (L06 runs are M3): `mood` is `sleeping` when
 * paused, else `idle`. Storage usage (L02 `agent_storage_usage`) is M4: `usedBytes`/`status` are
 * null until then.
 *
 * The §5.1 validation rules live here as pure functions so the renderer and `agents.validate` run
 * the same code (AC 2).
 */

const IsoTime = z.iso.datetime();

export const AgentIdSchema = idSchema('agt');
export const TemplateIdSchema = idSchema('tpl');
export const DraftIdSchema = idSchema('drf');

/** Ranges of L10 §2 and §5.1. Character counts are UTF-16 lengths, as the renderer measures. */
export const AGENT_LIMITS = {
  nameMax: 32,
  roleMax: 40,
  descriptionMax: 280,
  instructionsMin: 20,
  instructionsMax: 50_000,
  mascotSeedMax: 64,
  templateNameMax: 48,
  extraDirsMax: 20,
  taskLimit: { min: 1, max: 8 },
  maxSteps: { min: 5, max: 500 },
  maxRunMinutes: { min: 1, max: 240 },
  temperature: { min: 0, max: 2 },
  maxOutputTokensMin: 256,
  /** 100 MiB – 1 TiB (L02 §5.12); null = unlimited. */
  storageLimitBytes: { min: 104_857_600, max: 1_099_511_627_776 },
  defaultStorageLimitBytes: 5_368_709_120,
  /** Non-archived agents, and all agents including archived (§5.1). */
  workspaceActiveMax: 200,
  workspaceTotalMax: 1_000,
  templatesMax: 200,
  /** Newest 50 kept, plus version 1 (§2). */
  instructionVersionsMax: 51,
  recentActivityMax: 20,
} as const;

/** Upper bound on a model or connection id string (L04 owns the format). */
const ModelRef = z.string().min(1).max(128);
const PathString = z.string().min(1).max(4_096);

// ---------------------------------------------------------------------------------------------
// Enums

export const MASCOT_SHAPES = [
  'circle',
  'square',
  'diamond',
  'cloud',
  'drop',
  'capsule',
  'star',
  'bean',
] as const;
export const MASCOT_HUES = [
  'coral',
  'tangerine',
  'honey',
  'moss',
  'mint',
  'lagoon',
  'sky',
  'iris',
  'orchid',
  'cocoa',
  'fog',
] as const;
export const MASCOT_ACCESSORIES = [
  'none',
  'cap',
  'tophat',
  'beanie',
  'crown',
  'glasses',
  'sunglasses',
  'monocle',
  'earring',
  'cigar',
  'bowtie',
  'scarf',
  'headphones',
  'tuft',
  'moustache',
] as const;

export const MascotSeedSchema = z.string().regex(/^[a-z0-9-]{1,64}$/);
export const MascotSpecSchema = z.strictObject({
  seed: MascotSeedSchema,
  shape: z.enum(MASCOT_SHAPES),
  hue: z.enum(MASCOT_HUES),
  accessory: z.enum(MASCOT_ACCESSORIES),
});
export type MascotSpec = z.infer<typeof MascotSpecSchema>;

export const AgentMoodSchema = z.enum([
  'idle',
  'thinking',
  'working',
  'speaking',
  'success',
  'error',
  'waiting',
  'sleeping',
]);
export const ReasoningEffortSchema = z.enum(['low', 'medium', 'high', 'max']);

/** L09 §5.1 mode order: `plan` < `ask` < `auto-edit` < `full-access` (array order). */
export const AGENT_PERMISSION_MODES = ['plan', 'ask', 'auto-edit', 'full-access'] as const;
export const AgentPermissionModeSchema = z.enum(AGENT_PERMISSION_MODES);
/** L09 §5.6 audience order, narrowest first. */
export const AUDIENCES = ['only-me', 'workspace', 'anyone'] as const;
export const AudienceSchema = z.enum(AUDIENCES);
/** §2 `external_memory`, narrowest first. */
export const EXTERNAL_MEMORY_LEVELS = ['off', 'pinned', 'pinned-and-recall'] as const;
export const ExternalMemorySchema = z.enum(EXTERNAL_MEMORY_LEVELS);
/** §2 `browser_profile`: `shared`, `own` or an L23 profile id. */
export const BrowserProfileSchema = z.union([z.enum(['shared', 'own']), idSchema('bpr')]);

/** §4.1. `deleting` rows are never returned. */
export const AgentStateSchema = z.enum(['active', 'paused', 'archived']);
/** §6: `unknown` until L04's catalogue is served (M2); `missing` when no model is chosen. */
export const ModelStatusSchema = z.enum(['ok', 'missing', 'provider-disconnected', 'unknown']);
export const CompactPolicySchema = z.enum(['auto', 'off']);

// ---------------------------------------------------------------------------------------------
// Nested parts

/** L16 catalogue integration id (`github`, `slack`…), not a prefixed id. */
export const IntegrationIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
export const TOOL_ACCESS_LEVELS = ['off', 'read', 'write'] as const;
export const AgentToolGrantSchema = z.strictObject({
  integrationId: IntegrationIdSchema,
  access: z.enum(TOOL_ACCESS_LEVELS),
  requiresApproval: z.boolean(),
});
const ToolGrants = z.array(AgentToolGrantSchema).max(200);

/** §5.5.1 `external_runtime_acks` entry; rows hold letters `A` or `N` (L05 §2.5: M = O < A < N). */
export const RuntimeAckRowSchema = z.strictObject({
  key: z.enum(['approval', 'scope', 'denylist']),
  letter: z.enum(['A', 'N']),
});
export const ExternalRuntimeAckSchema = z.strictObject({
  runtime: z.string().min(1).max(64),
  /** `local` or a `hst_` id. */
  targetKey: z.union([z.literal('local'), idSchema('hst')]),
  rows: z.array(RuntimeAckRowSchema).min(1).max(3),
});
const RuntimeAcks = z.array(ExternalRuntimeAckSchema).max(64);

export const AgentPermissionsSchema = z.object({
  mode: AgentPermissionModeSchema,
  canSendMessages: z.boolean(),
  canSpendMoney: z.boolean(),
  canDeleteFiles: z.boolean(),
  canPublish: z.boolean(),
  audience: AudienceSchema,
  browserProfile: BrowserProfileSchema,
  externalMemory: ExternalMemorySchema,
  externalKnowledge: z.boolean(),
  externalRuntimeAcks: RuntimeAcks,
});
export type AgentPermissions = z.infer<typeof AgentPermissionsSchema>;

export const ExtraDirSchema = z.strictObject({
  path: PathString,
  access: z.enum(['read', 'write']),
});

/** Storage settings of the agent row plus the usage summary (null until M4, L02 §5.12). */
export const AgentStorageSummarySchema = z.object({
  limitBytes: z.number().int().min(0).nullable(),
  outputDir: PathString,
  restrictToOutputDir: z.boolean(),
  extraDirs: z.array(ExtraDirSchema).max(AGENT_LIMITS.extraDirsMax),
  usedBytes: z.number().int().min(0).nullable(),
  status: z.enum(['ok', 'near', 'full']).nullable(),
});

export const AgentLimitsSchema = z.object({
  taskLimit: z.number().int(),
  maxSteps: z.number().int(),
  maxRunMinutes: z.number().int(),
});

/** §3.1: per-collection counts of `AgentSummary`; 0 until each owner exists. */
export const AgentCountsSchema = z.object({
  memory: z.number().int().min(0),
  knowledge: z.number().int().min(0),
  skills: z.number().int().min(0),
  routines: z.number().int().min(0),
  artifacts: z.number().int().min(0),
});

/** §2 `agent_activity` row (`ActivityRow`); `summary` is a message ref (§11, §5.6.4). */
export const AgentActivitySchema = z.object({
  /** `evt_` id of the source event, or `<evt_>:<stepId>` for tool rows. */
  id: z.string().min(1).max(160),
  at: IsoTime,
  kind: z.enum(['message', 'task', 'routine', 'memory', 'error', 'tool']),
  summary: KeyTextSchema,
  ref: z.object({ type: z.string().min(1).max(32), id: z.string().min(1).max(128) }).nullable(),
});
export type AgentActivity = z.infer<typeof AgentActivitySchema>;

/** §2 `agent_instruction_versions` (`agents.instructionVersions` item). */
export const InstructionAuthorSchema = z.enum(['user', 'import', 'template']);
export const InstructionVersionSchema = z.object({
  version: z.number().int().min(1),
  author: InstructionAuthorSchema,
  createdAt: IsoTime,
  text: z.string().max(AGENT_LIMITS.instructionsMax),
});
export type InstructionVersion = z.infer<typeof InstructionVersionSchema>;

// ---------------------------------------------------------------------------------------------
// Agent views (§3.1, §5.6, §11)

export const AgentSummarySchema = z.object({
  id: AgentIdSchema,
  rev: z.number().int().min(1),
  state: AgentStateSchema,
  name: z.string().min(1).max(AGENT_LIMITS.nameMax),
  role: z.string().min(1).max(AGENT_LIMITS.roleMax),
  description: z.string().max(AGENT_LIMITS.descriptionMax),
  mascot: MascotSpecSchema,
  mood: AgentMoodSchema,
  /** §5.6.2; null when idle (always null in M1). */
  activity: KeyTextSchema.nullable(),
  providerId: idSchema('prv').nullable(),
  modelId: ModelRef.nullable(),
  credentialId: idSchema('crd').nullable(),
  modelStatus: ModelStatusSchema,
  effort: ReasoningEffortSchema,
  fallbackModelId: ModelRef.nullable(),
  fallbackAllowCrossing: z.boolean(),
  /** Null = provider default. */
  temperature: z.number().nullable(),
  /** Null = model default capped at 16 000. */
  maxOutputTokens: z.number().int().nullable(),
  autoCompact: CompactPolicySchema,
  memoryEnabled: z.boolean(),
  knowledgeAutoInject: z.boolean(),
  tools: ToolGrants,
  /** Library skill names this agent switched off (L12). */
  disabledSkills: z.array(z.string().min(1).max(128)).max(500),
  permissions: AgentPermissionsSchema,
  storage: AgentStorageSummarySchema,
  limits: AgentLimitsSchema,
  workingCount: z.number().int().min(0),
  /** 0–1, 3 decimals. */
  contextUsage: z.number().min(0).max(1),
  counts: AgentCountsSchema,
  createdAt: IsoTime,
  updatedAt: IsoTime,
});
export type AgentSummary = z.infer<typeof AgentSummarySchema>;

/** `agents.get`: the summary plus current instructions and the newest 20 activity rows. */
export const AgentSchema = AgentSummarySchema.extend({
  instructions: z.string().max(AGENT_LIMITS.instructionsMax),
  instructionsVersion: z.number().int().min(1),
  recentActivity: z.array(AgentActivitySchema).max(AGENT_LIMITS.recentActivityMax),
});
export type Agent = z.infer<typeof AgentSchema>;

/** A deleted agent as other modules still name it (§2 `agent_tombstones`). */
export const AgentTombstoneSchema = z.object({
  id: AgentIdSchema,
  name: z.string().min(1).max(AGENT_LIMITS.nameMax),
  mascot: MascotSpecSchema,
  deletedAt: IsoTime,
});

// ---------------------------------------------------------------------------------------------
// Creation form and draft (§3.1, §4.2, §5.2)

export const CREATION_STEPS = ['start', 'identity', 'brain', 'abilities', 'review'] as const;
export const CreationStepSchema = z.enum(CREATION_STEPS);
export type CreationStep = z.infer<typeof CreationStepSchema>;

/** A skill the new agent will own (L12 creates it at create time; fake port until M4). */
export const FormSkillSchema = z.strictObject({
  name: z.string().min(1).max(64),
  title: z.string().max(120),
  description: z.string().max(1_024),
  instructions: z.string().max(AGENT_LIMITS.instructionsMax),
  files: z
    .array(z.strictObject({ name: z.string().min(1).max(255), sizeBytes: z.number().int().min(0) }))
    .max(100),
  tools: z.array(IntegrationIdSchema).max(64),
});

/** A knowledge item added in the form (L13 ingests it after commit; M4). */
export const FormKnowledgeItemSchema = z.strictObject({
  kind: z.enum(['file', 'link', 'folder', 'repo']),
  name: z.string().min(1).max(255),
  location: z.string().max(4_096),
  sizeBytes: z.number().int().min(0).optional(),
  source: z
    .strictObject({
      brand: z.string().min(1).max(32),
      itemCount: z.number().int().min(0),
      sync: z.literal('daily'),
    })
    .optional(),
});

/** §2 permission columns a desktop form may set; absent = the §5.2 defaults. */
export const FormPermissionsSchema = z.strictObject({
  mode: AgentPermissionModeSchema,
  canSendMessages: z.boolean(),
  canSpendMoney: z.boolean(),
  canDeleteFiles: z.boolean(),
  canPublish: z.boolean(),
  audience: AudienceSchema,
});

/**
 * `CreationForm` (`AgentForm`): the shape only, so a draft saves whatever the user typed.
 * Lengths are capped loosely; `validateForm` reports the §5.1 rules. `providerId`/`modelId` are
 * `''` while unchosen.
 */
export const CreationFormSchema = z.strictObject({
  templateId: TemplateIdSchema.nullable(),
  name: z.string().max(256),
  role: z.string().max(256),
  description: z.string().max(4_096),
  mascot: z.strictObject({
    seed: z.string().max(256),
    shape: z.string().max(32),
    hue: z.string().max(32),
    accessory: z.string().max(32),
  }),
  providerId: z.string().max(128),
  modelId: z.string().max(128),
  effort: ReasoningEffortSchema,
  instructions: z.string().max(100_000),
  tools: z.array(AgentToolGrantSchema).max(200),
  skills: z.array(FormSkillSchema).max(100),
  disabledSkills: z.array(z.string().min(1).max(128)).max(500),
  knowledge: z.array(FormKnowledgeItemSchema).max(200),
  permissions: FormPermissionsSchema.optional(),
});
export type CreationForm = z.infer<typeof CreationFormSchema>;

/** `agents.draft` output: this client's open draft (§4.2). */
export const AgentDraftSchema = z.object({
  id: DraftIdSchema,
  step: CreationStepSchema,
  form: CreationFormSchema,
});
export type AgentDraft = z.infer<typeof AgentDraftSchema>;

// ---------------------------------------------------------------------------------------------
// Templates (§2, §5.8)

export const TemplateNameSchema = z
  .string()
  .max(256)
  .refine((s) => s.trim().length >= 1 && s.trim().length <= AGENT_LIMITS.templateNameMax);

export const AgentTemplateSchema = z.object({
  id: TemplateIdSchema,
  name: z.string().min(1).max(AGENT_LIMITS.templateNameMax),
  role: z.string().max(AGENT_LIMITS.roleMax),
  description: z.string().max(AGENT_LIMITS.descriptionMax),
  mascot: MascotSpecSchema,
  /** Skill names: enabled non-built-in library skills plus the snapshot's names. */
  skills: z.array(z.string().min(1).max(128)).max(200),
  /** Snapshot of the source agent's own skills (`agent_template_skills`); `[]` until L12 (M4). */
  skillSnapshots: z.array(FormSkillSchema).max(100),
  savedAt: IsoTime,
  providerId: idSchema('prv').nullable(),
  modelId: ModelRef.nullable(),
  effort: ReasoningEffortSchema.nullable(),
  instructions: z.string().max(AGENT_LIMITS.instructionsMax).nullable(),
  tools: ToolGrants.nullable(),
});
export type AgentTemplate = z.infer<typeof AgentTemplateSchema>;

// ---------------------------------------------------------------------------------------------
// Onboarding starters (§5.10)

export const STARTER_IDS = ['lead', 'builder', 'reviewer', 'ci', 'researcher', 'analyst'] as const;
export const StarterIdSchema = z.enum(STARTER_IDS);
export const StarterAgentSchema = z.object({
  id: StarterIdSchema,
  /** English fallback; the renderer translates by id. */
  name: z.string().min(1).max(AGENT_LIMITS.nameMax),
  role: z.string().min(1).max(AGENT_LIMITS.roleMax),
  mascot: MascotSpecSchema,
});
export type StarterAgent = z.infer<typeof StarterAgentSchema>;

// ---------------------------------------------------------------------------------------------
// AgentPatch (§3.2): exact §2/§5.1 ranges; uniqueness, model availability and folder rules are
// checked by the Core (`validatePatch` below plus L09/L03 folder checks).

function trimmedLength(min: number, max: number) {
  return z
    .string()
    .max(max * 4 + 1_024)
    .refine((s) => {
      const n = s.trim().length;
      return n >= min && n <= max;
    }, `expected ${min}–${max} characters after trimming`);
}

const intIn = (r: { min: number; max: number }) => z.number().int().min(r.min).max(r.max);

export const AgentNameSchema = trimmedLength(1, AGENT_LIMITS.nameMax);
export const AgentRoleSchema = trimmedLength(1, AGENT_LIMITS.roleMax);
export const InstructionsSchema = trimmedLength(
  AGENT_LIMITS.instructionsMin,
  AGENT_LIMITS.instructionsMax,
);

export const AgentPatchSchema = z
  .strictObject({
    name: AgentNameSchema,
    role: AgentRoleSchema,
    description: z.string().max(AGENT_LIMITS.descriptionMax),
    mascot: MascotSpecSchema,
    providerId: idSchema('prv'),
    modelId: ModelRef,
    /** Null = the connection's default credential. */
    credentialId: idSchema('crd').nullable(),
    effort: ReasoningEffortSchema,
    fallbackModelId: ModelRef.nullable(),
    fallbackAllowCrossing: z.boolean(),
    temperature: z
      .number()
      .min(AGENT_LIMITS.temperature.min)
      .max(AGENT_LIMITS.temperature.max)
      .nullable(),
    /** Upper bound is the model's maximum (L04), checked by the Core. */
    maxOutputTokens: z
      .number()
      .int()
      .min(AGENT_LIMITS.maxOutputTokensMin)
      .max(10_000_000)
      .nullable(),
    autoCompact: CompactPolicySchema,
    instructions: InstructionsSchema,
    memoryEnabled: z.boolean(),
    knowledgeAutoInject: z.boolean(),
    /** Rows to set, one per integration; integrations not listed keep their grant. */
    tools: ToolGrants,
    /** Replaces the whole list (§5.5.1); adding an entry widens, removing narrows. */
    externalRuntimeAcks: RuntimeAcks,
    disabledSkills: z.array(z.string().min(1).max(128)).max(500),
    permissions: z
      .strictObject({
        mode: AgentPermissionModeSchema,
        canSendMessages: z.boolean(),
        canSpendMoney: z.boolean(),
        canDeleteFiles: z.boolean(),
        canPublish: z.boolean(),
        audience: AudienceSchema,
        browserProfile: BrowserProfileSchema,
        externalMemory: ExternalMemorySchema,
        externalKnowledge: z.boolean(),
      })
      .partial(),
    storage: z
      .strictObject({
        limitBytes: intIn(AGENT_LIMITS.storageLimitBytes).nullable(),
        outputDir: PathString,
        restrictToOutputDir: z.boolean(),
        extraDirs: z.array(ExtraDirSchema).max(AGENT_LIMITS.extraDirsMax),
      })
      .partial(),
    limits: z
      .strictObject({
        taskLimit: intIn(AGENT_LIMITS.taskLimit),
        maxSteps: intIn(AGENT_LIMITS.maxSteps),
        maxRunMinutes: intIn(AGENT_LIMITS.maxRunMinutes),
      })
      .partial(),
  })
  .partial()
  .refine((patch) => Object.keys(patch).length > 0, 'empty patch');
export type AgentPatch = z.infer<typeof AgentPatchSchema>;

// ---------------------------------------------------------------------------------------------
// §5.1 validation (shared by renderer and Core)

/** Error keys of §5.1 (`create.errors.<key>` in the renderer). */
export const AGENT_FIELD_ERRORS = [
  'nameRequired',
  'nameLong',
  'nameTaken',
  'roleRequired',
  'roleLong',
  'descriptionLong',
  'modelRequired',
  'modelUnavailable',
  'fallbackSame',
  'instructionsShort',
  'instructionsLong',
  'mascotInvalid',
  'toolUnknown',
  'dirInvalid',
  'dirForbidden',
  'dirNotWritable',
  'limitRange',
] as const;
export const AgentFieldErrorSchema = z.enum(AGENT_FIELD_ERRORS);
export type AgentFieldError = z.infer<typeof AgentFieldErrorSchema>;

export const FORM_ERROR_FIELDS = [
  'name',
  'role',
  'description',
  'mascot',
  'modelId',
  'instructions',
  'tools',
] as const;
export const StepErrorsSchema = z.partialRecord(z.enum(FORM_ERROR_FIELDS), AgentFieldErrorSchema);
export type StepErrors = z.infer<typeof StepErrorsSchema>;

export const PATCH_ERROR_FIELDS = ['name', 'modelId', 'fallbackModelId', 'tools'] as const;
export type PatchErrors = Partial<Record<(typeof PATCH_ERROR_FIELDS)[number], AgentFieldError>>;

/** What validation needs from outside the form; absent checks are skipped (the Core passes all). */
export interface AgentValidationContext {
  /** Names of the other non-deleting agents (compared by `agentNameKey`). */
  takenNames?: readonly string[];
  /**
   * L04: the model exists in an enabled profile of a connected provider. `providerId` is null for
   * a fallback, whose connection the model profile itself names.
   */
  isModelAvailable?: (modelId: string, providerId: string | null) => boolean;
  /** L16: the integration exists in the catalogue. */
  isKnownIntegration?: (integrationId: string) => boolean;
}

/** Stored display form of a name: trimmed, NFC (§2 `name`). */
export function normalizeAgentName(name: string): string {
  return name.trim().normalize('NFC');
}

/** §2 `name_key`: trimmed, accents folded, lower-case. Also used for template names. */
export function agentNameKey(name: string): string {
  return name.trim().normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase();
}

function isNameTaken(name: string, taken: readonly string[] | undefined): boolean {
  if (!taken || taken.length === 0) return false;
  const key = agentNameKey(name);
  return taken.some((other) => agentNameKey(other) === key);
}

function toolsError(
  tools: readonly { integrationId: string }[],
  ctx: AgentValidationContext,
): AgentFieldError | undefined {
  const seen = new Set<string>();
  for (const { integrationId } of tools) {
    if (seen.has(integrationId)) return 'toolUnknown';
    seen.add(integrationId);
    if (ctx.isKnownIntegration && !ctx.isKnownIntegration(integrationId)) return 'toolUnknown';
  }
  return undefined;
}

function validateIdentity(form: CreationForm, ctx: AgentValidationContext, out: StepErrors): void {
  const name = form.name.trim();
  if (!name) out.name = 'nameRequired';
  else if (name.length > AGENT_LIMITS.nameMax) out.name = 'nameLong';
  else if (isNameTaken(name, ctx.takenNames)) out.name = 'nameTaken';
  const role = form.role.trim();
  if (!role) out.role = 'roleRequired';
  else if (role.length > AGENT_LIMITS.roleMax) out.role = 'roleLong';
  if (form.description.length > AGENT_LIMITS.descriptionMax) out.description = 'descriptionLong';
  if (!MascotSpecSchema.safeParse(form.mascot).success) out.mascot = 'mascotInvalid';
}

function validateBrain(form: CreationForm, ctx: AgentValidationContext, out: StepErrors): void {
  if (!form.modelId || !form.providerId) out.modelId = 'modelRequired';
  else if (ctx.isModelAvailable && !ctx.isModelAvailable(form.modelId, form.providerId))
    out.modelId = 'modelUnavailable';
  const instructions = form.instructions.trim().length;
  if (instructions < AGENT_LIMITS.instructionsMin) out.instructions = 'instructionsShort';
  else if (instructions > AGENT_LIMITS.instructionsMax) out.instructions = 'instructionsLong';
}

/**
 * §5.1 for one creation step (`review` and `all` check every step). The renderer's
 * `validateStep` and `agents.validate` both call this (AC 2).
 */
export function validateForm(
  step: CreationStep | 'all',
  form: CreationForm,
  ctx: AgentValidationContext = {},
): StepErrors {
  const errors: StepErrors = {};
  const all = step === 'review' || step === 'all';
  if (all || step === 'identity') validateIdentity(form, ctx, errors);
  if (all || step === 'brain') validateBrain(form, ctx, errors);
  if (all || step === 'abilities') {
    const tools = toolsError(form.tools, ctx);
    if (tools) errors.tools = tools;
  }
  return errors;
}

/** First step with an error (Review jumps back to it), or null. */
export function firstInvalidStep(
  form: CreationForm,
  ctx: AgentValidationContext = {},
): CreationStep | null {
  return (
    CREATION_STEPS.slice(0, -1).find(
      (step) => Object.keys(validateForm(step, form, ctx)).length > 0,
    ) ?? null
  );
}

/**
 * The §5.1 rules an `AgentPatch` can still break after its schema parsed: name uniqueness, model
 * and fallback availability, `fallbackSame`, tool catalogue. `current` is the stored agent.
 */
export function validatePatch(
  patch: AgentPatch,
  current: { providerId: string | null; modelId: string | null; fallbackModelId: string | null },
  ctx: AgentValidationContext = {},
): PatchErrors {
  const errors: PatchErrors = {};
  if (patch.name !== undefined && isNameTaken(patch.name, ctx.takenNames))
    errors.name = 'nameTaken';
  const providerId = patch.providerId ?? current.providerId;
  const modelId = patch.modelId ?? current.modelId;
  const touchesModel = patch.providerId !== undefined || patch.modelId !== undefined;
  if (touchesModel) {
    if (!providerId || !modelId) errors.modelId = 'modelRequired';
    else if (ctx.isModelAvailable && !ctx.isModelAvailable(modelId, providerId))
      errors.modelId = 'modelUnavailable';
  }
  const fallback =
    patch.fallbackModelId !== undefined ? patch.fallbackModelId : current.fallbackModelId;
  if (fallback !== null && (touchesModel || patch.fallbackModelId !== undefined)) {
    if (fallback === modelId) errors.fallbackModelId = 'fallbackSame';
    else if (
      patch.fallbackModelId !== undefined &&
      ctx.isModelAvailable &&
      !ctx.isModelAvailable(fallback, null)
    )
      errors.fallbackModelId = 'modelUnavailable';
  }
  if (patch.tools) {
    const tools = toolsError(patch.tools, ctx);
    if (tools) errors.tools = tools;
  }
  return errors;
}
