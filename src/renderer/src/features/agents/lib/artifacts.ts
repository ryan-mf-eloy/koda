import type { Agent, Artifact, ArtifactType } from '@/domain';
import { releaseArtifacts, restoreArtifacts } from './storage';

/** Types in the order the filter lists them. */
export const artifactTypes: ArtifactType[] = [
  'document',
  'sheet',
  'slides',
  'pdf',
  'image',
  'chart',
  'markdown',
  'code',
  'page',
];

export type ArtifactSort = 'updated' | 'name' | 'size' | 'type';
export const artifactSorts: ArtifactSort[] = ['updated', 'name', 'size', 'type'];

export interface ArtifactQuery {
  search?: string;
  type?: ArtifactType | 'all';
  sort?: ArtifactSort;
}

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Filter by type and search text (title, summary, extension), then sort. Never mutates. */
export function queryArtifacts(list: Artifact[], query: ArtifactQuery): Artifact[] {
  const needle = fold(query.search?.trim() ?? '');
  const type = query.type ?? 'all';
  const filtered = list.filter(
    (item) =>
      (type === 'all' || item.type === type) &&
      (!needle ||
        fold(item.title).includes(needle) ||
        fold(item.summary).includes(needle) ||
        fold(item.extension) === needle),
  );
  const sort = query.sort ?? 'updated';
  const byName = (a: Artifact, b: Artifact) => a.title.localeCompare(b.title);
  return [...filtered].sort((a, b) => {
    switch (sort) {
      case 'name':
        return byName(a, b);
      case 'size':
        return b.sizeBytes - a.sizeBytes || byName(a, b);
      case 'type':
        return artifactTypes.indexOf(a.type) - artifactTypes.indexOf(b.type) || byName(a, b);
      default:
        return b.updatedAt.localeCompare(a.updatedAt) || byName(a, b);
    }
  });
}

/** Types present in a list, in filter order. */
export function presentTypes(list: Artifact[]): ArtifactType[] {
  return artifactTypes.filter((type) => list.some((item) => item.type === type));
}

export function totalSize(list: Pick<Artifact, 'sizeBytes'>[]): number {
  return list.reduce((sum, item) => sum + item.sizeBytes, 0);
}

/** A deletion that can be undone: what was removed and where it sat. */
export interface RemovedArtifacts {
  items: { artifact: Artifact; index: number }[];
}

/** The agent without these artifacts, with storage usage reduced by their size. */
export function removeArtifacts<A extends Agent>(
  agent: A,
  ids: string[],
): { agent: A; removed: RemovedArtifacts } {
  const items = agent.artifacts
    .map((artifact, index) => ({ artifact, index }))
    .filter(({ artifact }) => ids.includes(artifact.id));
  const gone = items.map((item) => item.artifact);
  return {
    agent: {
      ...agent,
      artifacts: agent.artifacts.filter((artifact) => !ids.includes(artifact.id)),
      storage: releaseArtifacts(agent.storage, gone),
    },
    removed: { items },
  };
}

/** Undo `removeArtifacts`: puts each artifact back where it was and adds its size back. */
export function restoreRemoved<A extends Agent>(agent: A, removed: RemovedArtifacts): A {
  const artifacts = [...agent.artifacts];
  for (const { artifact, index } of [...removed.items].sort((a, b) => a.index - b.index)) {
    if (artifacts.some((item) => item.id === artifact.id)) continue;
    artifacts.splice(Math.min(index, artifacts.length), 0, artifact);
  }
  const added = removed.items
    .map((item) => item.artifact)
    .filter((artifact) => !agent.artifacts.some((item) => item.id === artifact.id));
  return { ...agent, artifacts, storage: restoreArtifacts(agent.storage, added) };
}

/** The artifact before/after `id` in a list, wrapping around; `undefined` for a single item. */
export function neighbour(list: Artifact[], id: string, step: 1 | -1): Artifact | undefined {
  if (list.length < 2) return undefined;
  const index = list.findIndex((item) => item.id === id);
  if (index === -1) return list[0];
  return list[(index + step + list.length) % list.length];
}

/** Spreadsheet column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** Where to go for "Open in conversation": the chat or the task it came from. */
export function originPath(artifact: Pick<Artifact, 'origin'>): string | undefined {
  if (!artifact.origin) return undefined;
  return artifact.origin.kind === 'conversation'
    ? `/chat/${artifact.origin.id}`
    : `/tasks/${artifact.origin.id}`;
}

/** "14:20" for today, "Dec 8" this year, "Dec 8, 2025" before. */
export function formatArtifactDate(iso: string, now: Date = new Date(), locale = 'en'): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  }
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(date);
}
