import type { KnowledgeItem, KnowledgeSourceBrand } from '@/domain';
import type { IntegrationBrand } from '@/design-system/brands';

export type { KnowledgeSourceBrand };

/** Tools that can be connected as a knowledge source, in the order they are offered. */
export const knowledgeSources = [
  'google-drive',
  'onedrive',
  'sharepoint',
  'dropbox',
  'notion',
  'confluence',
  'github',
] as const satisfies readonly (KnowledgeSourceBrand & IntegrationBrand)[];

/** What a source calls the things you pick in it (an i18n key under `knowledge.connect.unit`). */
export const sourceUnit: Record<KnowledgeSourceBrand, 'folders' | 'pages' | 'repos'> = {
  'google-drive': 'folders',
  onedrive: 'folders',
  sharepoint: 'folders',
  dropbox: 'folders',
  notion: 'pages',
  confluence: 'pages',
  github: 'repos',
  gitlab: 'repos',
  bitbucket: 'repos',
};

/** The mock folders/pages each source offers (names live in i18n under `knowledge.connect.picks`). */
export const sourcePicks = [
  { id: 'specs', items: 18 },
  { id: 'research', items: 42 },
  { id: 'handbook', items: 27 },
  { id: 'notes', items: 64 },
] as const;
export type SourcePickId = (typeof sourcePicks)[number]['id'];

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter += 1)}`;

/**
 * Items added (or retried) in this session that are still indexing; only these simulate indexing
 * (fixtures stay as they are). An id leaves the set once its item is indexed or removed.
 */
const fresh = new Set<string>();
export const isFresh = (id: string) => fresh.has(id);
export const forgetFresh = (id: string) => {
  fresh.delete(id);
};
const markFresh = (item: KnowledgeItem): KnowledgeItem => {
  fresh.add(item.id);
  return item;
};

/** A failed item sent back to indexing (it simulates progress again, like a new one). */
export function reindex(item: KnowledgeItem): KnowledgeItem {
  return markFresh({ ...item, status: 'indexing', progress: 0.05 });
}

/** `https://` is added when the user typed a bare host. Empty input gives null. */
export function normalizeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function fileItem(file: { name: string; size: number }, now: string): KnowledgeItem {
  return markFresh({
    id: nextId('kn'),
    kind: 'file',
    name: file.name,
    location: `~/Koda/knowledge/${file.name}`,
    sizeBytes: file.size,
    status: 'indexing',
    progress: 0.08,
    addedAt: now,
  });
}

export function linkItem(url: string, now: string): KnowledgeItem {
  return markFresh({
    id: nextId('kn'),
    kind: 'link',
    name: url.replace(/^https?:\/\//i, ''),
    location: url,
    status: 'indexing',
    progress: 0.05,
    addedAt: now,
  });
}

/** Where each tool lives, kept as the item's location. */
const sourceHome: Record<KnowledgeSourceBrand, string> = {
  'google-drive': 'https://drive.google.com',
  onedrive: 'https://onedrive.live.com',
  sharepoint: 'https://sharepoint.com',
  dropbox: 'https://www.dropbox.com',
  notion: 'https://www.notion.so',
  confluence: 'https://atlassian.net/wiki',
  github: 'https://github.com',
  gitlab: 'https://gitlab.com',
  bitbucket: 'https://bitbucket.org',
};

/** A connected tool as one knowledge item, named after what was picked in it. */
export function sourceItem(
  brand: KnowledgeSourceBrand,
  picks: { name: string; items: number }[],
  now: string,
): KnowledgeItem {
  const itemCount = picks.reduce((sum, pick) => sum + pick.items, 0);
  return markFresh({
    id: nextId('src'),
    kind: brand === 'github' ? 'repo' : 'folder',
    name: picks.map((pick) => pick.name).join(', '),
    location: sourceHome[brand],
    status: 'indexing',
    progress: 0.04,
    addedAt: now,
    source: { brand, itemCount, sync: 'daily' },
  });
}

/** Brands already connected among `items`. */
export function connectedSources(items: KnowledgeItem[]): Set<KnowledgeSourceBrand> {
  const brands = new Set<KnowledgeSourceBrand>();
  for (const item of items) if (item.source) brands.add(item.source.brand);
  return brands;
}

/** One indexing tick: progress grows by `step` and the item becomes indexed at 100%. */
export function advanceIndexing(item: KnowledgeItem, step: number): KnowledgeItem {
  if (item.status !== 'indexing') return item;
  const progress = Math.min(1, (item.progress ?? 0) + step);
  return progress >= 1
    ? { ...item, status: 'indexed', progress: undefined }
    : { ...item, progress };
}
