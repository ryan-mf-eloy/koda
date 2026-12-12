import type {
  AgentLiveItem,
  StatusSnapshotEntity,
  StatusWatchItem,
} from '@koda/contracts/entities/status';
import type { StatusSnapshot } from '@/domain';
import { legacyEntityId } from '../legacy/fixture-ids';
import type { Translate } from './agents';
import { activityLine } from './tools';

/**
 * Status and live-facts view mappers (L22 §3, L10 §3.3, L30 §5.3): `status.watch` items folded
 * into one snapshot, the snapshot as the status bar's older view while it still reads one, and
 * `agents.live` items as the live store's entries. Unknown stays unknown (AGENTS.md rule 12).
 */

/** Applies a `status.watch` item: `full` replaces, `patch` overwrites whole top-level fields. */
export function applyStatusItem(
  current: StatusSnapshotEntity | undefined,
  item: StatusWatchItem,
): StatusSnapshotEntity | undefined {
  if ('full' in item) return item.full;
  return current ? { ...current, ...item.patch } : current;
}

/**
 * The older `StatusSnapshot` view (views/reports.ts) the status bar reads until it moves to the
 * entity (R-b). It has no way to say "unknown", so a snapshot whose money, memory or sync is
 * unknown has no older view (`undefined`): the bar then shows nothing rather than an invented number.
 */
export function toLegacyStatus(entity: StatusSnapshotEntity): StatusSnapshot | undefined {
  if (
    entity.todayCostUsd === null ||
    entity.memoryBytes === null ||
    entity.sync === 'none' ||
    entity.terminals === null ||
    entity.hostsOnline === null ||
    entity.hostsTotal === null
  )
    return undefined;
  return {
    runningAgents: entity.runningAgents,
    needsYou: entity.needsYou,
    todayTokens: entity.todayTokens,
    todayCostUsd: entity.todayCostUsd,
    ...(entity.branch ? { branch: entity.branch } : {}),
    ...(entity.ci && entity.ci !== 'unknown' ? { ci: entity.ci } : {}),
    terminals: entity.terminals,
    ports: (entity.ports ?? []).map(({ port, label }) => ({ port, label })),
    memoryBytes: entity.memoryBytes,
    hostsOnline: entity.hostsOnline,
    hostsTotal: entity.hostsTotal,
    sync: entity.sync,
    version: entity.version,
  };
}

/** One agent's live state as the screens show it (the shape of the live store's entries). */
export interface AgentLiveView {
  /** The id the screens route by (`legacyEntityId`: the fixture slug on the web). */
  agentId: string;
  mood: AgentLiveItem['mood'];
  /** The translated activity line; null when idle. */
  activity: string | null;
  workingCount: number;
  /** Share (0–1) of the context window in use; null when the Core has no snapshot. */
  contextUsage: number | null;
}

/** The used share of the window of a context snapshot; null when it is empty of a limit. */
export function contextShare(usage: AgentLiveItem['contextUsage']): number | null {
  if (!usage || usage.limitTokens <= 0) return null;
  const used = usage.categories.reduce((sum, category) => sum + category.tokens, 0);
  return Math.min(1, used / usage.limitTokens);
}

export function toAgentLiveView(item: AgentLiveItem, translate: Translate): AgentLiveView {
  return {
    agentId: legacyEntityId(item.agentId),
    mood: item.mood,
    activity: activityLine(item.activity, translate),
    workingCount: item.workingCount,
    contextUsage: contextShare(item.contextUsage),
  };
}
