import {
  AGENT_LIMITS,
  AgentSchema,
  AgentSummarySchema,
  ExternalRuntimeAcksSchema,
  MascotSpecSchema,
  type Agent,
  type AgentActivity,
  type AgentSummary,
  type MascotSpec,
} from '@koda/contracts/entities/agent';
import { KodaError, toIso } from '../kernel';
import type { IntegrationGrants, ModelCatalog, ModelStatus, SkillsPort } from './ports';
import type { AgentRow, AgentStore } from './store';

/** Builds the `AgentSummary` and `Agent` views of a row (L10 §3.1, §5.6), M1 subset. */

export interface ViewDeps {
  store: AgentStore;
  catalog: ModelCatalog;
  skills: SkillsPort;
  grants: IntegrationGrants;
  recentActivity(agentId: string, limit: number): AgentActivity[];
}

export function mascotOf(row: {
  mascot_seed: string;
  mascot_shape: string;
  mascot_hue: string;
  mascot_accessory: string;
}): MascotSpec {
  return MascotSpecSchema.parse({
    seed: row.mascot_seed,
    shape: row.mascot_shape,
    hue: row.mascot_hue,
    accessory: row.mascot_accessory,
  });
}

/** §6: `missing` without a chosen model; otherwise L04's answer (`unknown` in M1). */
export function modelStatusOf(row: AgentRow, catalog: ModelCatalog): ModelStatus {
  if (!row.provider_id || !row.model_id) return 'missing';
  return catalog.status(row.provider_id, row.model_id);
}

function runtimeAcks(raw: string): AgentSummary['permissions']['externalRuntimeAcks'] {
  const parsed = ExternalRuntimeAcksSchema.safeParse(JSON.parse(raw));
  // A stored value the schema refuses is read as the narrowest value (§2 default).
  return parsed.success ? parsed.data : [];
}

export function permissionsOf(row: AgentRow): AgentSummary['permissions'] {
  return {
    mode: row.perm_mode as AgentSummary['permissions']['mode'],
    canSendMessages: row.perm_send === 1,
    canSpendMoney: row.perm_spend === 1,
    canDeleteFiles: row.perm_delete === 1,
    canPublish: row.perm_publish === 1,
    audience: row.perm_audience as AgentSummary['permissions']['audience'],
    browserProfile: row.browser_profile as AgentSummary['permissions']['browserProfile'],
    externalMemory: row.external_memory as AgentSummary['permissions']['externalMemory'],
    externalKnowledge: row.external_knowledge === 1,
    externalRuntimeAcks: runtimeAcks(row.external_runtime_acks),
  };
}

export function summaryOf(row: AgentRow, deps: ViewDeps): AgentSummary {
  if (row.state === 'deleting') throw new KodaError('agent.not_found');
  const summary = {
    id: row.id,
    rev: row.rev,
    state: row.state,
    name: row.name,
    role: row.role,
    description: row.description,
    mascot: mascotOf(row),
    // §5.6.1 rows 1 and 9: no runs exist in M1 (L06 is M3).
    mood: row.state === 'paused' ? 'sleeping' : 'idle',
    activity: null,
    providerId: row.provider_id,
    modelId: row.model_id,
    credentialId: row.credential_id,
    modelStatus: modelStatusOf(row, deps.catalog),
    effort: row.effort,
    fallbackModelId: row.fallback_model_id,
    fallbackAllowCrossing: row.fallback_allow_crossing === 1,
    temperature: row.temperature,
    maxOutputTokens: row.max_output_tokens,
    autoCompact: row.compact_policy,
    memoryEnabled: row.memory_enabled === 1,
    knowledgeAutoInject: row.knowledge_auto_inject === 1,
    tools: deps.grants.list(row.id),
    disabledSkills: deps.skills.disabledSkills(row.id),
    permissions: permissionsOf(row),
    storage: {
      limitBytes: row.storage_limit_bytes,
      outputDir: row.output_dir,
      restrictToOutputDir: row.restrict_to_output_dir === 1,
      extraDirs: deps.store.extraDirs(row.id),
      // L02 `agent_storage_usage` is M4: unknown until then (AGENTS.md rule 12).
      usedBytes: null,
      status: null,
    },
    limits: {
      taskLimit: row.task_limit,
      maxSteps: row.max_steps_per_run,
      maxRunMinutes: row.max_run_minutes,
    },
    workingCount: 0,
    contextUsage: 0,
    counts: {
      memory: 0,
      knowledge: 0,
      skills: deps.skills.count(row.id),
      routines: 0,
      artifacts: 0,
    },
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
  return AgentSummarySchema.parse(summary);
}

export function agentOf(row: AgentRow, deps: ViewDeps): Agent {
  const summary = summaryOf(row, deps);
  const current = deps.store.version(row.id, row.instructions_version);
  return AgentSchema.parse({
    ...summary,
    instructions: current?.text ?? '',
    instructionsVersion: row.instructions_version,
    recentActivity: deps.recentActivity(row.id, AGENT_LIMITS.recentActivityMax),
  });
}
