import { homedir } from 'node:os';
import type { EffectiveMode } from '@koda/contracts/entities/guardrails';
import {
  builtInDenylist,
  createGuardrailsPolicy,
  expandDenyEntries,
  realpathAll,
  type CoveredRows,
  type GuardrailsPolicy,
  type PolicyEnvironment,
  type RunFactsSource,
  type RunPolicyFacts,
  type ToolClassesSource,
} from '../../guardrails';
import type { Secrets } from '../../secrets';
import type { GuardrailsPolicyFacade } from '../routes/guardrails';
import type { Kernel } from './types';

/**
 * Step 6 of the M3 breakdown §2.5 (L09, package G): the policy module over the kernel, M's row
 * MAC (through `CoveredRows`, failing closed while M's methods are absent) and the run facts of
 * the runs, agents and conversations tables. Ports other packages have not landed yet take their
 * safe values: no tool is known to `explain`, the sandbox is required and inactive off Windows,
 * and the kill switch reads A's state once A wires it.
 */

const MODES: readonly EffectiveMode[] = ['plan', 'ask', 'auto-edit', 'full-access'];
const asMode = (value: unknown, fallback: EffectiveMode): EffectiveMode =>
  MODES.includes(value as EffectiveMode) ? (value as EffectiveMode) : fallback;

/** M's protocol (L03 §5.14). Any throw from the vault is a refusal: nothing unsigned applies. */
export function coveredRowsOf(vault: Secrets['vault']): CoveredRows {
  return {
    unlocked: () => vault.state() === 'unlocked',
    prepare: (changes) => vault.prepareCovered(changes),
    sign: (table, key, canonical, tx, ticket) => vault.rowMac(table, key, canonical, tx, ticket),
    verify(table, key, canonical, mac) {
      try {
        return (vault.verifyRowMac(table, key, canonical, mac) as unknown) === true;
      } catch {
        return false;
      }
    },
  };
}

interface FactsRow {
  run_id: string | null;
  root_run_id: string | null;
  session_id: string;
  agent_id: string;
  unattended: number | null;
  initiating_principal: string | null;
  instruction_source: string | null;
  run_mode: string | null;
  conversation_mode: string | null;
  perm_mode: string;
  perm_send: number;
  perm_spend: number;
  perm_delete: number;
  perm_publish: number;
  output_dir: string;
  restrict_to_output_dir: number;
  runtime: string | null;
  host_id: string | null;
}

const AGENT_COLUMNS = `a.id AS agent_id, a.perm_mode, a.perm_send, a.perm_spend, a.perm_delete, a.perm_publish,
  a.output_dir, a.restrict_to_output_dir`;

/** Run facts from the runs, agents and conversations tables (owners: S, L10, L06). */
export function runFactsOverDb(k: Kernel): RunFactsSource {
  const extraDirs = (agentId: string) =>
    k.db.conn
      .prepare('SELECT path, access FROM agent_extra_dirs WHERE agent_id = ?')
      .all(agentId) as {
      path: string;
      access: 'read' | 'write';
    }[];
  const toFacts = (row: FactsRow): RunPolicyFacts => ({
    runId: row.run_id,
    rootRunId: row.root_run_id,
    sessionId: row.session_id,
    agentId: row.agent_id,
    unattended: row.unattended === 1,
    principal: row.initiating_principal ?? 'local-desktop',
    instructionSource:
      row.instruction_source === 'agent' || row.instruction_source === 'external'
        ? row.instruction_source
        : 'owner',
    conversationMode: asMode(row.run_mode ?? row.conversation_mode ?? row.perm_mode, 'ask'),
    agentMode: asMode(row.perm_mode, 'ask'),
    // M verifies `perm_mac` (L03 §5.14); until it does, the agent's mode is not trusted above ask.
    agentMacValid: false,
    delegationCap: null,
    originModeCap: null,
    runtime: row.runtime ?? 'native',
    hostId: row.host_id,
    flags: {
      send: row.perm_send === 1,
      spend: row.perm_spend === 1,
      delete: row.perm_delete === 1,
      publish: row.perm_publish === 1,
    },
    restrictToOutputDir: row.restrict_to_output_dir === 1,
    outputDir: row.output_dir,
    extraDirs: extraDirs(row.agent_id),
    worktree: null,
    repoRoot: null,
    tempDir: null,
  });
  return {
    forRun(runId) {
      const row = k.db.conn
        .prepare(
          `SELECT r.id AS run_id, r.root_run_id, r.session_id, r.unattended, r.initiating_principal,
             r.instruction_source, r.permission_mode AS run_mode, r.runtime, r.host_id,
             c.permission_mode AS conversation_mode, ${AGENT_COLUMNS}
           FROM runs r JOIN agents a ON a.id = r.agent_id JOIN conversations c ON c.id = r.conversation_id
           WHERE r.id = ?`,
        )
        .get(runId) as FactsRow | undefined;
      return row ? toFacts(row) : null;
    },
    forSession(sessionId) {
      const row = k.db.conn
        .prepare(
          `SELECT NULL AS run_id, NULL AS root_run_id, s.id AS session_id, 0 AS unattended,
             'local-desktop' AS initiating_principal, 'owner' AS instruction_source, NULL AS run_mode,
             (SELECT runtime FROM runs WHERE session_id = s.id ORDER BY rowid DESC LIMIT 1) AS runtime, s.host_id, c.permission_mode AS conversation_mode, ${AGENT_COLUMNS}
           FROM sessions s JOIN conversations c ON c.id = s.conversation_id
             JOIN agents a ON a.id = c.lead_agent_id
           WHERE s.id = ?`,
        )
        .get(sessionId) as FactsRow | undefined;
      return row ? toFacts(row) : null;
    },
    agentRuntime(agentId) {
      // Agents carry no runtime column: the runtime of the agent's latest run, else native.
      const row = k.db.conn
        .prepare(
          `SELECT (SELECT runtime FROM runs WHERE agent_id = a.id ORDER BY rowid DESC LIMIT 1) AS runtime
           FROM agents a WHERE a.id = ?`,
        )
        .get(agentId) as { runtime: string | null } | undefined;
      return row ? (row.runtime ?? 'native') : undefined;
    },
  };
}

/** Until T's registry is wired, no tool is known (explain answers `tool.not_found`). */
const NO_TOOLS: ToolClassesSource = { lookup: () => null };

/** Until P and A land: the sandbox is required and inactive off Windows; nothing else caps. */
const PENDING_ENVIRONMENT: PolicyEnvironment = {
  killEngaged: () => false,
  sandbox: () => ({
    required: process.platform !== 'win32',
    active: false,
    allowUnsandboxed: false,
  }),
  integrityCapped: () => false,
  storageFull: () => false,
};

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

export function buildGuardrails(k: Kernel, deps: { secrets: Secrets }) {
  const home = homedir();
  const platform =
    process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux';
  const builtIn = realpathAll(builtInDenylist(home, platform, k.config.dataDir));
  const policy: GuardrailsPolicy = createGuardrailsPolicy({
    db: k.db,
    feed: k.feed,
    events: k.events,
    clock: k.clock,
    ids: k.ids,
    covered: coveredRowsOf(deps.secrets.vault),
    machine: {
      home,
      caseInsensitive: platform !== 'linux',
      denylist: () => [
        ...builtIn,
        ...expandDenyEntries(stringList(k.settings.get('guardrails.denylistExtra')), home),
      ],
      vaultUnlocked: () => deps.secrets.vault.state() === 'unlocked',
    },
    env: PENDING_ENVIRONMENT,
    runs: runFactsOverDb(k),
    tools: NO_TOOLS,
    shellTarget: platform === 'win32' ? 'win32' : 'posix',
    auditRetentionDays: () => {
      const days = k.settings.get('guardrails.auditRetentionDays');
      return typeof days === 'number' ? days : 90;
    },
  });
  // The daily audit prune (§5.17) is background work: not in safe mode (L01 §5.3).
  if (!k.config.safeMode) policy.start();
  return { policy, facade: guardrailsFacade(policy) };
}

export function guardrailsFacade(p: GuardrailsPolicy): GuardrailsPolicyFacade {
  return {
    rules: (input) => p.rules.list(input),
    egress: (input) => p.egress.list(input),
    enforcement: (agentId, hostId) => p.guardrails.enforcement(agentId, hostId),
    explain: (sessionId, toolName, args) => p.guardrails.explain(sessionId, toolName, args),
    audit: (input) => p.audit.list(input),
    createRule: (rule, by) => p.rules.create(rule, by),
    updateRule: (ruleId, rule, by) => p.rules.update(ruleId, rule, by),
    deleteRule: (ruleId, by) => p.rules.remove(ruleId, by),
    confirmRule: (ruleId, accept, by) => p.rules.confirm(ruleId, accept, by),
    addEgressHost: (input, by) => p.egress.add(input, by),
    removeEgressHost: (input, by) => p.egress.remove(input, by),
    clearFileTaint: (path, hostId, by) => p.taint.clearFileTaint(path, hostId ?? null, by),
  };
}
