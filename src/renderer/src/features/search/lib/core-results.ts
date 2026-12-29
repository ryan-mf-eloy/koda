import { pullSearchTarget } from '@/services';
import { FolderGit2, GitPullRequest, FileText } from 'lucide-react';
import type { SearchGroup, SearchHit } from '@/domain';
import type { AvatarAgent } from '@/design-system/mascots';
import type { ResultGroup, SearchItem } from './results';
import type { GroupId, Scope } from './scope';

/** The indexed groups of L25 §3.1. Commands and settings are always local. */
export const CORE_GROUPS: readonly GroupId[] = ['agents', 'conversations', 'artifacts', 'projects'];

/** Whether a palette scope draws on `search.query` at all. */
export function scopeUsesCore(scope: Scope | null): boolean {
  return (
    scope === null ||
    scope === 'agents' ||
    scope === 'conversations' ||
    scope === 'channels' ||
    scope === 'projects' ||
    scope === 'artifacts'
  );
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

function hitItem(hit: SearchHit, context: CoreHitContext): SearchItem | undefined {
  const id = context.entityId(hit.entityId);
  const snippet = hit.snippet
    ? {
        subtitle: hit.snippet,
        subtitleRanges:
          hit.snippetRanges?.map(([start, end]) => [start, end] as [number, number]) ?? [],
      }
    : {};
  if (hit.kind === 'repo' || hit.kind === 'pull') {
    const target = hit.kind === 'pull' ? pullSearchTarget(hit.entityId) : undefined;
    if (hit.kind === 'pull' && !target) return;
    const repoId = target?.repoId ?? hit.entityId,
      number = target?.number;
    const alias = context.entityId(repoId);
    const key = hit.kind === 'repo' ? 'repo:' + alias : 'pr:' + alias + ':' + number;
    const existing = context.local.get(key);
    return {
      id: key,
      group: 'projects',
      title: hit.title,
      leading: existing?.leading ?? {
        kind: 'icon',
        icon: hit.kind === 'repo' ? FolderGit2 : GitPullRequest,
      },
      ...(existing?.subtitle ? { subtitle: existing.subtitle } : {}),
      ...snippet,
      ...(number ? { meta: { kind: 'text', text: '#' + number } } : {}),
      href: context.route(hit.href),
    };
  }
  // Tasks and automations still come from the local index; the Core answers none before M7's sources.
  if (hit.kind === 'task' || hit.kind === 'automation') return;
  if (hit.kind === 'artifact') {
    const route = context.route(hit.href).split('?')[0];
    return {
      id: 'artifact:' + id,
      group: 'artifacts',
      title: hit.title,
      ...snippet,
      leading: { kind: 'icon', icon: FileText },
      ...(hit.at ? { meta: { kind: 'time', at: hit.at } } : {}),
      href: route + '?section=artifacts&artifact=' + encodeURIComponent(hit.entityId),
    };
  }
  const kind = hit.kind;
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
  return { ...base, ...snippet, title: hit.title, href: context.route(hit.href) };
}

/** `search.query` groups as palette result groups, in the Core's order and with its ranges. */
export function coreResultGroups(groups: SearchGroup[], context: CoreHitContext): ResultGroup[] {
  return groups
    .filter((group) => CORE_GROUPS.includes(group.id as GroupId))
    .map((group) => ({
      id: group.id as GroupId,
      total: group.total,
      items: group.items.flatMap((hit) => {
        const item = hitItem(hit, context);
        if (!item) return [];
        return [
          {
            item,
            ranges: hit.ranges.map(([start, end]) => [start, end] as [number, number]),
            score: hit.score,
          },
        ];
      }),
    }));
}

/**
 * Local groups with indexed groups replaced by the Core's answer (L30 §5.9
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
