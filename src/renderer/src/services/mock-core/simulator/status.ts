import type { StatusSnapshotEntity } from '@koda/contracts/entities/status';
import { statusSnapshot as fixture } from '../../../mocks/workspace';
import type { MockKernel } from '../kernel';
import type { MockSeedName } from '../seed';
import type { MockAmbient } from './ambient';
import type { MockApprovals } from './approvals';
import type { MockRuns } from './runs';
import type { MockUsage } from './usage';

export interface StatusDeps {
  kernel: MockKernel;
  runs: MockRuns;
  approvals: MockApprovals;
  ambient: MockAmbient;
  usage: MockUsage;
  version: string;
}

/** The workspace facts no M3 module measures, from the web fixtures (default seed only). */
interface Base {
  todayTokens: number;
  todayCostUsd: number | null;
  branch?: string;
  ci?: StatusSnapshotEntity['ci'];
  terminals: number | null;
  ports: StatusSnapshotEntity['ports'];
  memoryBytes: number | null;
  processes: StatusSnapshotEntity['processes'];
  hostsOnline: number | null;
  hostsTotal: number | null;
  sync: StatusSnapshotEntity['sync'];
}

function baseFor(seed: MockSeedName): Base {
  if (seed === 'empty') {
    return {
      todayTokens: 0,
      todayCostUsd: null,
      // As the real Core: no source for terminals or hosts yet, so unknown (adv-m3 #31).
      terminals: null,
      ports: null,
      memoryBytes: null,
      processes: null,
      hostsOnline: null,
      hostsTotal: null,
      sync: 'none',
    };
  }
  return {
    todayTokens: fixture.todayTokens,
    todayCostUsd: fixture.todayCostUsd,
    ...(fixture.branch ? { branch: fixture.branch } : {}),
    ...(fixture.ci ? { ci: fixture.ci } : {}),
    terminals: fixture.terminals,
    ports: fixture.ports.map((port) => ({ ...port, pid: null, hostId: null })),
    memoryBytes: Math.round(fixture.memoryBytes),
    // The web demo's split of the fixture memory (the real Core measures it, L22 §3.1).
    processes: (
      [
        ['agents', 0.34, 3],
        ['renderer', 0.27, 1],
        ['core', 0.18, 1],
        ['main', 0.12, 1],
        ['terminals', 0.09, 2],
      ] as const
    ).map(([category, share, count]) => ({
      category,
      bytes: Math.round(fixture.memoryBytes * share),
      count,
      cpuPercent: null,
    })),
    hostsOnline: fixture.hostsOnline,
    hostsTotal: fixture.hostsTotal,
    sync: fixture.sync,
  };
}

/**
 * `status.snapshot` of the mock Core (L22 §3.1): running agents, needs-you and the kill switch
 * from the simulator, today's tokens from the scripted runs on top of the fixture day. Fields no
 * module measures at M3 come from the web fixtures (a seeded workspace) or are unknown (`null`).
 */
export class MockStatus {
  private readonly base: Base;

  constructor(
    private readonly deps: StatusDeps,
    seed: MockSeedName,
  ) {
    this.base = baseFor(seed);
  }

  snapshot(): StatusSnapshotEntity {
    const { kernel, runs, approvals, ambient, usage } = this.deps;
    const active = runs.active().filter((run) => run.state !== 'queued' && run.startedAt);
    const real = active.map((run) => ({
      agentId: run.agentId,
      runId: run.id,
      sessionId: run.sessionId,
      conversationId: run.conversationId,
      startedAt: run.startedAt ?? run.queuedAt,
      activity: { key: 'agent.activity.tool', params: { tool: run.runtime } },
    }));
    // The web demo's idle workers count too, as the agents of the old simulator did.
    const running = [...real, ...ambient.running()];
    const today = usage.today();
    const { todayTokens, todayCostUsd, ...facts } = this.base;
    return {
      runningAgents: new Set(running.map((row) => row.agentId)).size,
      running,
      needsYou:
        approvals.list().filter((row) => row.state === 'pending').length +
        ambient.needsYou().length,
      todayTokens: todayTokens + today.tokens,
      // A seeded workspace carries the fixture day's money; an empty one reads usage.today.
      todayCostUsd:
        todayCostUsd ?? (today.billedMicro === null ? null : today.billedMicro / 1_000_000),
      todayEquivalentUsd: null,
      today: {
        inputTokens: today.inputTokens,
        outputTokens: today.outputTokens,
        cachedTokens: today.cachedTokens,
        requests: today.requests,
        cliTurns: today.cliTurns,
        unpricedRequests: today.unpricedRequests,
        estimatedRequests: today.estimatedRequests,
        topModels: today.topModels.map((row) => ({
          modelId: row.modelId,
          label: row.label,
          tokens: row.tokens,
          billedUsd: null,
          equivalentUsd: null,
          share: row.share,
        })),
      },
      ...facts,
      cpuPercent: null,
      syncDetail: { lastSuccessAt: null, failing: 0, jobs: [] },
      usage: [],
      // One unread decision item per pending approval, as `inbox.latest` serves them.
      notificationsUnread: approvals.list().filter((row) => row.state === 'pending').length,
      guardrails: {
        killSwitch: runs.killSwitch ? 'engaged' : 'off',
        sandbox: null,
        owedOnHosts: [],
      },
      autonomousHosts: [],
      version: this.deps.version,
      sampledAt: kernel.iso(),
    };
  }
}
