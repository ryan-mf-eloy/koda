import type { MainToCoreMessage } from '@koda/contracts/host-bridge';
import { shortcutSpec } from '@koda/contracts/shortcuts';
import type { ContextModule } from '../../context';
import { familyOfBrand } from '../../context';
import type { CatalogueModule } from '../../catalogue';
import type { EngineRuns, RunAgent } from '../../engine';
import type { GuardrailsPolicy, KillSwitchService, ToolClassesSource } from '../../guardrails';
import type { Providers } from '../../providers';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import type { ToolsModule } from '../../tools';
import type { CoveredSigning } from './covered';
import { buildGuardrails, machineDenylist, type guardrailsFacade } from './guardrails';
import { buildSafety, killSwitchKeys, type SafetyArea } from './guardrails-safety';
import { interimCalls } from './safety-adapters';
import { late, type Late } from './late';
import { egressPolicyOf, messageLookupOf } from './m3-wiring';
import { buildProcesses, sandboxFacade, type ProcessesArea } from './processes';
import { shellTaintOf } from './sandboxed-spawner';
import { streamingSpawnerOf } from './streaming-spawner';
import { createTools } from './tools';
import { buildToolInputs, type ToolInputsModule } from './tools-ui';
import { callCostOf } from './usage';
import type { Spend } from '../../usage';
import type { Activity } from '@koda/contracts/host-bridge';
import type { Kernel } from './types';

/**
 * Steps 4 to 6 of the M3 breakdown §2.5 with every wave-1 port real (M3 integration): processes and
 * sandbox (P), tools (T, U), guardrails policy (G) and safety (A), each reading the others late
 * where the construction order puts the owner after the consumer. The runner (N, wave 2) builds
 * the tool pipeline and the context assembler from what this returns.
 */
export interface M3Area {
  procs: ProcessesArea;
  tools: ToolsModule;
  toolInputs: ToolInputsModule;
  guardrails: { policy: GuardrailsPolicy; facade: ReturnType<typeof guardrailsFacade> };
  safety: SafetyArea;
  sandbox: ReturnType<typeof sandboxFacade>;
  /** P's spawner as T's workspace consumes it (for the runner's scopes). */
  streamingSpawner: ReturnType<typeof streamingSpawnerOf>;
  /** S's messages as U's `react` tool consumes them (for the runner's tool set). */
  messages: ReturnType<typeof messageLookupOf>;
  /** Main → Core `shortcut.fired` / `tray.action` (kill switch); true when handled. */
  hostMessage(message: MainToCoreMessage): boolean;
  close(): void;
}

export function buildM3(
  k: Kernel,
  deps: {
    secrets: Secrets;
    signing: CoveredSigning;
    storage: Storage;
    catalogue: CatalogueModule;
    providers: Late<Providers>;
    engineRuns: Late<EngineRuns>;
    /** L's `Spend` (L21 §5.4) for A's budgets and the run table's counts for the tray. */
    spend: Spend;
    activity: () => Activity;
  },
): M3Area {
  const { secrets, signing } = deps;
  const policyLate = late<GuardrailsPolicy>('guardrails');
  const killLate = late<KillSwitchService>('kill-switch');
  const killEngaged = () => killLate.isSet() && killLate.get().isEngaged();
  const denylist = machineDenylist(k);
  // 4. processes and sandbox (P): G's egress lists and denylist, A's egress approval (late).
  const procs = buildProcesses(k, {
    signing,
    effective: (row) => secrets.rowMac.reader.effective('unsandboxed_targets', row),
    denylist,
    egressPolicy: egressPolicyOf(k, policyLate, killEngaged),
    // A's `egress` approval needs the runner's step (N); until then a blocked host is refused.
    egressApprovals: { raise: () => undefined },
    shellTaint: shellTaintOf(k, policyLate),
  });
  // 5. tools (T) and U's agent inputs; S's session log is set on `toolInputs` at step 8.
  const tools = createTools(k, { secrets, storage: deps.storage, signing });
  const toolInputs = buildToolInputs(k);
  const toolClasses: ToolClassesSource = {
    lookup(name) {
      const spec = tools.registry.spec(name);
      if (!spec) return null;
      const dynamic = typeof spec.classes === 'function';
      return {
        classes: dynamic ? (spec.listedClasses ?? []) : (spec.classes as never),
        dynamicClasses: dynamic,
      };
    },
  };
  // 6. guardrails (G): kill switch (A), sandbox (P) and integrity (M) read late.
  const guardrails = buildGuardrails(k, {
    secrets,
    signing,
    denylist,
    tools: toolClasses,
    env: {
      killEngaged,
      sandbox(hostId) {
        const target = hostId ?? 'local';
        const status = target === 'local' ? procs.sandbox.status() : 'unavailable';
        return {
          required: !(target === 'local' && process.platform === 'win32'),
          active: status === 'active',
          allowUnsandboxed: procs.targets.get(target).allowUnsandboxed,
        };
      },
      integrityCapped: () => secrets.rowMac.reader.capAtAsk(),
      storageFull: () => false,
    },
  });
  policyLate.set(guardrails.policy);
  // 6. safety (A): approvals, budgets, limits and the kill switch.
  const safety = buildSafety(k, {
    signing,
    policy: guardrails.policy,
    engineRuns: deps.engineRuns,
    sandboxRows: () => procs.targets.rows(),
    integrity: {
      state: () => {
        const view = secrets.rowMac.integrity.view();
        return {
          reviewPending: view.reviewPending,
          resets: view.resets,
          anchorUnconfirmed: view.anchorUnconfirmed,
        };
      },
    },
    cost: callCostOf(deps.catalogue, deps.providers, () => k.clock.now()),
    calls: interimCalls(k),
    // T's background jobs are the in-flight work until the runner (N) aborts model calls too.
    inFlight: { abortAll: () => tools.jobs.killAll() },
    bridge: k.ports.hostBridge,
    spend: deps.spend,
    activity: deps.activity,
  });
  killLate.set(safety.killSwitch);
  // L03 §5.14 item 1, L09 AC 67: an engagement recorded while locked is signed at unlock.
  const offUnlock = secrets.vault.onUnlocked(() => {
    safety.killSwitch.onVaultUnlocked().catch((error: unknown) => {
      k.logger.warn('kill switch not signed at unlock', { error });
    });
  });
  // L09 §5.16: the global shortcut, from the user's override or the catalogue (not in safe mode).
  if (safety.host && !k.config.safeMode) {
    const fallback = shortcutSpec('kill-switch')?.defaultKeys.other ?? [];
    const keys = killSwitchKeys(k.settings.get('shortcuts.overrides'), fallback);
    void safety.host.register(keys);
  }
  return {
    procs,
    tools,
    toolInputs,
    guardrails,
    safety,
    sandbox: sandboxFacade({
      feed: k.feed,
      targets: procs.targets,
      state: () => safety.killSwitch.state(),
    }),
    streamingSpawner: streamingSpawnerOf(procs.processes.spawner, process.platform),
    messages: messageLookupOf(k),
    hostMessage: (message) => safety.host?.handle(message) ?? false,
    close() {
      offUnlock();
      safety.stop();
      guardrails.policy.stop();
      void procs.close();
    },
  };
}

/** X's `sessions.send` size check (L07 AC 26) for one addressed agent's model. */
export function messageFitsOf(
  k: Pick<Kernel, 'db'>,
  context: ContextModule,
  providers: Late<Providers>,
): (text: string, agent: RunAgent) => void {
  const maxOutput = k.db.conn.prepare('select max_output_tokens from agents where id = ?').pluck();
  return (text, agent) => {
    if (!agent.modelId) return;
    const directory = providers.get().directory;
    const model = directory.model(agent.modelId);
    if (!model) return;
    const brand = directory.connection(model.connectionId)?.brand;
    context.accounting.assertMessageFits(
      text,
      {
        profile: model.profile,
        agentMaxOutputTokens: (maxOutput.get(agent.id) as number | null | undefined) ?? null,
      },
      brand ? { slug: model.slug, family: familyOfBrand(brand) } : undefined,
    );
  };
}
