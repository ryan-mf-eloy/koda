import { StatusSnapshotSchema, type StatusSnapshotEntity } from '@koda/contracts/entities/status';
import { isRemotePrincipal, type Principal } from '@koda/contracts/principal';
import { toIso, type Clock } from '../kernel';
import type {
  InboxUnread,
  KillSwitchView,
  NeedsYouCount,
  RunningRuns,
  SandboxView,
  TodayUsageSource,
} from './ports';

/**
 * One `StatusSnapshot` (L22 §3.1, §5.1) from real state. A field whose source does not exist yet
 * is unknown, never invented (AGENTS.md rule 12): at M3 the process metrics, ports and
 * `processes` are `null`, `sync` is `none`, `ci`, `branch` and `remote` are absent, the host list is
 * the local machine, and the autonomous-host and usage-chip lists are empty.
 */

export interface SnapshotSources {
  terminals?:
    | {
        activeCount(): number | null;
        ports(): StatusSnapshotEntity['ports'];
        onPortsChanged(fn: () => void): () => void;
      }
    | undefined;
  clock: Clock;
  runs: RunningRuns;
  needsYou: NeedsYouCount;
  inbox: InboxUnread;
  today: TodayUsageSource;
  killSwitch: KillSwitchView;
  sandbox: SandboxView;
  version: string;
}

const MICRO = 1_000_000;
const usd = (micro: number | null): number | null => (micro === null ? null : micro / MICRO);

export function assembleSnapshot(sources: SnapshotSources): StatusSnapshotEntity {
  const running = sources.runs.running().map((run) => ({
    agentId: run.agentId,
    runId: run.runId,
    sessionId: run.sessionId,
    conversationId: run.conversationId,
    startedAt: toIso(run.startedAt),
    activity: run.activity,
  }));
  const today = sources.today.today();
  // The parse is the gate: ids and shapes the sources hand over are checked once, here.
  return StatusSnapshotSchema.parse({
    runningAgents: new Set(running.map((run) => run.agentId)).size,
    running,
    needsYou: sources.needsYou.count(),
    todayTokens: today.tokens,
    todayCostUsd: usd(today.billedMicro),
    todayEquivalentUsd: usd(today.equivalentMicro),
    today: {
      inputTokens: today.inputTokens,
      outputTokens: today.outputTokens,
      cachedTokens: today.cachedTokens,
      requests: today.requests,
      cliTurns: today.cliTurns,
      unpricedRequests: today.unpricedRequests,
      estimatedRequests: today.estimatedRequests,
      topModels: today.topModels.map((model) => ({
        modelId: model.modelId,
        label: model.label,
        tokens: model.tokens,
        billedUsd: usd(model.billedMicro),
        equivalentUsd: usd(model.equivalentMicro),
        share: model.share,
      })),
    },
    terminals: sources.terminals?.activeCount() ?? null,
    ports: sources.terminals?.ports() ?? null,
    memoryBytes: null,
    cpuPercent: null,
    processes: null,
    hostsOnline: null,
    hostsTotal: null,
    sync: 'none',
    syncDetail: { lastSuccessAt: null, failing: 0, jobs: [] },
    usage: [],
    notificationsUnread: sources.inbox.unread(),
    guardrails: {
      killSwitch: sources.killSwitch.isEngaged() ? 'engaged' : 'off',
      sandbox: sources.sandbox.local(),
      owedOnHosts: [],
    },
    autonomousHosts: [],
    version: sources.version,
    sampledAt: null,
  });
}

/**
 * What a principal may see (L22 §3.2, §7): a remote principal gets no process metrics or ports
 * and `running[].activity` without params (environment details stay on the desktop).
 */
export function forPrincipal(
  snapshot: StatusSnapshotEntity,
  principal: Principal,
): StatusSnapshotEntity {
  if (!isRemotePrincipal(principal)) return snapshot;
  return {
    ...snapshot,
    ports: null,
    processes: null,
    memoryBytes: null,
    cpuPercent: null,
    running: snapshot.running.map((run) => ({ ...run, activity: { key: run.activity.key } })),
  };
}
