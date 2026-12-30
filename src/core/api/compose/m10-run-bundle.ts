import { readFile } from 'node:fs/promises';
import * as z from 'zod';
import { ReasoningEffortSchema } from '@koda/contracts/entities/agent-parts';
import { ProviderBrandSchema } from '@koda/contracts/entities/provider';
import { InstructionSourceSchema, RunTriggerSchema } from '@koda/contracts/entities/session';
import { LocaleSchema } from '@koda/contracts/entities/settings';
import { BRANDS } from '@koda/contracts/providers/brands';
import { PrincipalSchema } from '@koda/contracts/schemas/principal';
import type { BundleModel, RunBundleV1 } from '@koda/contracts/link/run-bundle';
import type { TrustedCheckout } from '../../code';
import { autoCompactFromColumn } from '../../engine';
import type { RunBundles } from '../../hosts';
import type { IntegrationAccessRows } from '../../integrations';
import { KodaError } from '../../kernel';
import type { MemoryModule } from '../../memory';
import type { ProviderNet } from '../../providers';
import type { Secrets } from '../../secrets';
import { createProfileStore } from '../../settings';
import type { SkillsModule } from '../../skills';
import type { Blobs } from '../../storage';
import type { MirroredFiles } from '../../uploads';
import { resolveZone } from '../../usage';
import type { CoveredSigning } from './covered';
import type { M3Area } from './m3';
import { bundleHistory } from './m10-bundle-history';
import { bundleLibrary } from './m10-bundle-library';
import { bundleModels, noneSignedIn, type BundleModelsDeps } from './m10-bundle-models';
import { bundlePolicy } from './m10-bundle-policy';
import { bundleTools, type CarriedParts, type HostEnv } from './m10-bundle-tools';
import { bundleValues } from './m10-bundle-values';
import type { Kernel } from './types';

/**
 * Puts together what a run takes to a host (L24b §5.15). It is read from the owners at the moment
 * the run is sent, with the same checks as for a run here. No secret is in it: the values follow
 * once the host has the run (§5.10).
 */

const flag = z.literal([0, 1]).transform(Boolean);
const RunRow = z.object({
  agent_id: z.string().transform((id) => id as `agt_${string}`),
  root_run_id: z.string(),
  conversation_id: z.string().transform((id) => id as `cnv_${string}`),
  trigger: RunTriggerSchema,
  initiating_principal: PrincipalSchema,
  instruction_source: InstructionSourceSchema,
  unattended: flag,
  runtime: z.string(),
  model_id: z.string(),
  effort: ReasoningEffortSchema.nullable(),
  auto_compact: z.string(),
  automation_id: z.string().nullable(),
  repo_id: z.string().nullable(),
  worktree_id: z.string().nullable(),
  folder_host: z.string().nullable(),
  name: z.string(),
  role: z.string(),
  temperature: z.number().nullable(),
  max_output_tokens: z.int().nullable(),
  compact_policy: z.string(),
  task_limit: z.int(),
  max_steps_per_run: z.int(),
  max_run_minutes: z.int(),
  browser_profile: z.string(),
  instructions: z.string().nullable(),
});
const RUN = `select r.agent_id, r.root_run_id, r.conversation_id, r.trigger, r.initiating_principal,
    r.instruction_source, r.unattended, r.runtime, r.model_id, r.effort, c.auto_compact,
    o.automation_id, w.repo_id, w.id as worktree_id, p.host_id as folder_host,
    a.name, a.role, a.temperature, a.max_output_tokens, a.compact_policy, a.task_limit,
    a.max_steps_per_run, a.max_run_minutes, a.browser_profile, v.text as instructions
   from runs r join conversations c on c.id = r.conversation_id join agents a on a.id = r.agent_id
    left join agent_instruction_versions v on v.agent_id = a.id
      and v.version = a.instructions_version
    left join automation_runs o on o.id = r.automation_run_id
    left join worktrees w on w.id = c.worktree_id left join repos p on p.id = w.repo_id
  where r.id = ?`;
const MINUTE = 60_000;

export interface RunBundleDeps extends Omit<BundleModelsDeps, 'clock' | 'signedIn'> {
  m3: M3Area;
  signing: Pick<CoveredSigning, 'effective'>;
  secrets: Pick<Secrets, 'store' | 'redactor'>;
  skills: Pick<SkillsModule, 'carried'>;
  memory: Pick<MemoryModule, 'pins'>;
  files: Pick<MirroredFiles, 'of'>;
  net: Pick<ProviderNet, 'keyOrigin'>;
  checkout(worktreeId: string): TrustedCheckout;
  connections: { carried: CarriedParts; policy: Pick<IntegrationAccessRows, 'grant'> };
  hostEnv(hostId: string): HostEnv;
  blobs: Pick<Blobs, 'pathOf'>;
}

export function runBundles(k: Kernel, deps: RunBundleDeps): RunBundles {
  const { db } = k;
  const { m3, secrets, connections } = deps;
  const runRow = db.conn.prepare(RUN);
  const lastOrd = db.conn
    .prepare('select max(ord) from messages where conversation_id = ?')
    .pluck();
  const models = bundleModels({ ...deps, clock: k.clock, signedIn: noneSignedIn });
  const policy = bundlePolicy(k, deps);
  const carried = bundleTools(k, {
    ...{ carried: connections.carried, registry: m3.tools.registry, env: deps.hostEnv },
    redactor: secrets.redactor,
    grant(integrationId, agentId) {
      const found = connections.policy.grant(integrationId, agentId);
      return found && { integrationId, access: found.access, requiresApproval: found.askFirst };
    },
  });
  const library = bundleLibrary({ ...deps, db });
  const history = bundleHistory(db, (messageId) => deps.files.of(messageId));
  const profile = createProfileStore(k);
  const setting = (key: string) => {
    const value: unknown = k.settings.get(key);
    return typeof value === 'string' ? value : undefined;
  };

  /** Where the host sends the key. A key that is bound to another place does not leave (L03 §5.4). */
  function originOf({ modelId, connection }: BundleModel): string {
    const brand = ProviderBrandSchema.parse(connection.brand);
    const baseUrl = connection.baseUrl ?? BRANDS[brand].defaultBaseUrl;
    if (baseUrl === null) throw new KodaError('provider.invalid_url');
    return deps.net.keyOrigin({
      ...{ connectionId: modelId.slice(0, modelId.indexOf(':')), brand, baseUrl },
      ...{ credentialId: null, secret: null, credentialKind: 'api-key' },
    });
  }

  /** Refused here when the person does not trust the project, so nothing of it is sent. */
  function placeOf(worktreeId: string): RunBundleV1['checkout'] {
    const { folder, project, gitConfigHash, profile: author } = deps.checkout(worktreeId);
    return {
      ...{ folder, project, gitConfigHash, coAuthor: k.settings.get('git.coAuthor') !== false },
      ...(author ? { profile: author } : {}),
    };
  }

  function agentOf(row: z.infer<typeof RunRow>, runId: string): RunBundleV1['agent'] {
    const { agent_id: id, name, role, temperature, max_output_tokens: longest, effort } = row;
    return {
      ...{ id, name, role, instructions: row.instructions ?? '', runtime: 'native' },
      locale: LocaleSchema.catch('en').parse(setting('agentLocale')),
      timeZone: resolveZone(setting('timezone') ?? 'auto', k.clock.zone()),
      userName: profile.get()?.name ?? '',
      ...(temperature === null ? {} : { temperature }),
      ...(longest === null ? {} : { maxOutputTokens: longest }),
      compactPolicy: row.compact_policy === 'off' ? 'off' : 'auto',
      ...(effort === null ? {} : { effort }),
      permissionMode: m3.guardrails.policy.guardrails.effectiveMode(runId),
      limits: {
        ...{ taskLimit: row.task_limit, maxSteps: row.max_steps_per_run },
        maxRunMinutes: row.max_run_minutes,
      },
    };
  }

  return {
    async build({ runId, hostId, sessionId, hostSessionId, input }, keep) {
      const row = RunRow.optional().parse(runRow.get(runId));
      if (!row) throw new KodaError('run.not_found', { params: { id: runId } });
      // Package D1 brings the command-line agents to a host with a Core.
      if (row.runtime !== 'native') throw new KodaError('host.unsupported_operation');
      if (row.worktree_id !== null && row.folder_host !== hostId)
        throw new KodaError('code.worktree_not_found');
      const checkout = row.worktree_id === null ? undefined : placeOf(row.worktree_id);
      const { agent_id: agentId, root_run_id: rootRunId, conversation_id: conversationId } = row;
      const source = row.instruction_source;
      const skills = await library.skills(agentId, source === 'external', keep);
      // The memories first: one that came from elsewhere taints the session (L11 §5.6).
      const memory = library.memory(agentId, runId);
      const said = hostSessionId === null ? history(sessionId, agentId) : undefined;
      const seed = said?.messages.length
        ? { historyBlobId: await keep(Buffer.from(JSON.stringify(said), 'utf8')) }
        : ('none' as const);
      const left = m3.safety.budgets.remaining({ rootRunId, agentId });
      const place = {
        ...{ runId, sessionId, agentId, automationId: row.automation_id, repoId: row.repo_id },
        browserProfile: row.browser_profile,
      };
      const tools = await carried(
        {
          ...{ runId, sessionId, agentId, hostId, worktreeId: row.worktree_id },
          profileId: checkout?.profile?.id,
          tainted: m3.guardrails.policy.taint.state(sessionId) === 'tainted',
        },
        policy.tools(),
        keep,
        (id) => readFile(deps.blobs.pathOf(id)),
      );
      const { credentialRefs, ...given } = tools;
      const { mcpTools } = given;
      const chain = models(agentId, row.model_id, hostId);
      return {
        v: 1,
        run: {
          ...{ id: runId as `run_${string}`, trigger: row.trigger, input },
          ...{ principal: row.initiating_principal, instructionSource: source },
          unattended: row.unattended,
        },
        session: {
          ...{ conversationId, hostSessionId: hostSessionId as `ses_${string}` | null, seed },
          nextOrd: Number(lastOrd.get(conversationId) ?? 0) + 1,
          autoCompact: autoCompactFromColumn(row.auto_compact),
        },
        ...(checkout ? { checkout } : {}),
        agent: agentOf(row, runId),
        ...chain,
        credentialRefs: [...chain.credentialRefs, ...credentialRefs],
        ...{ skills, memory },
        tools: given,
        guardrails: policy.guardrails(place),
        home: {
          ...{ tools: [], knowledgeItemIds: [], skillIds: [], routineIds: [], workerAgentIds: [] },
          ...{ mcp: homeServers(mcpTools), vaultEntries: [] },
        },
        budget: {
          ...{ runCapMicroUsd: left.runMicroUsd, periodCapMicroUsd: left.periodMicroUsd },
          runCapTokens: left.runTokens,
          ...{ basis: left.basis, maxTurns: row.max_steps_per_run },
          maxWallMs: row.max_run_minutes * MINUTE,
        },
      };
    },

    credentials: bundleValues({
      ...{ store: secrets.store, lending: connections.carried.lending, originOf },
      logger: k.logger.child({ module: 'host-runs' }),
    }),
  };
}

/** What the host may ask this desktop to call. */
function homeServers(tools: RunBundleV1['tools']['mcpTools']): RunBundleV1['home']['mcp'] {
  const servers = new Map<(typeof tools)[number]['serverId'], string[]>();
  for (const { via, serverId, name } of tools)
    if (via === 'home') servers.set(serverId, [...(servers.get(serverId) ?? []), name]);
  return [...servers].map(([serverId, names]) => ({ serverId, tools: names }));
}
