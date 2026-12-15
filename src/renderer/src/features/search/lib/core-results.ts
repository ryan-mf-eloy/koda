import type { SearchGroup, SearchHit } from '@/domain';
import type { AvatarAgent } from '@/design-system/mascots';
import type { ResultGroup, SearchItem } from './results';
import type { GroupId, Scope } from './scope';

/** The groups `search.query` answers at M1 (L25 §3.1); the rest stay local. */
export const CORE_GROUPS: readonly GroupId[] = ['agents', 'conversations'];

/** Whether a palette scope draws on `search.query` at all. */
export function scopeUsesCore(scope: Scope | null): boolean {
  return scope === null || scope === 'agents' || scope === 'conversations' || scope === 'channels';
}

export interface CoreHitContext {
  /** Items of the local index, by id (`agent:<id>`), to reuse their leading and subtitle. */
  local: ReadonlyMap<string, SearchItem>;
  /** Agents known to the window (for the avatar of a hit the local index lacks). */
  agents: ReadonlyMap<string, AvatarAgent>;
  /** Maps a contract id to the id the window routes by (`legacyEntityId`). */
  entityId: (id: string) => string;
  /** Maps a Core href to the window's route (`legacyRoute`). */
  route: (href: string) => string;
}

function hitItem(hit: SearchHit, context: CoreHitContext): SearchItem {
  const id = context.entityId(hit.entityId);
  const kind = hit.kind === 'agent' ? 'agent' : 'conversation';
  const local = context.local.get(`${kind}:${id}`);
  const agent = hit.kind === 'agent' ? context.agents.get(hit.entityId) : undefined;
  const channel = hit.kind === 'conversation' && hit.title.startsWith('#');
  const base: SearchItem = local ?? {
    id: `${kind}:${id}`,
    group: hit.kind === 'agent' ? 'agents' : 'conversations',
    title: hit.title,
    leading: agent ? { kind: 'agent', agent } : { kind: 'channel', agents: [] },
    ...(hit.at ? { meta: { kind: 'time' as const, at: hit.at } } : {}),
    ...(channel ? { channel } : {}),
  };
  return { ...base, title: hit.title, href: context.route(hit.href) };
}

/** `search.query` groups as palette result groups, in the Core's order and with its ranges. */
export function coreResultGroups(groups: SearchGroup[], context: CoreHitContext): ResultGroup[] {
  return groups
    .filter((group) => CORE_GROUPS.includes(group.id as GroupId))
    .map((group) => ({
      id: group.id as GroupId,
      total: group.total,
      items: group.items.map((hit) => ({
        item: hitItem(hit, context),
        ranges: hit.ranges.map(([start, end]) => [start, end] as [number, number]),
        score: hit.score,
      })),
    }));
}

/**
 * Local groups with the agents and conversations groups replaced by the Core's answer (L30 §5.9
 * row 20). Groups keep the palette order of `scope.ts`.
 */
export function mergeCoreGroups(
  local: ResultGroup[],
  core: ResultGroup[] | undefined,
  order: readonly GroupId[],
): ResultGroup[] {
  if (!core) return local;
  const kept = local.filter((group) => !CORE_GROUPS.includes(group.id));
  const all = [...kept, ...core];
  return order.flatMap((id) => all.filter((group) => group.id === id));
}
