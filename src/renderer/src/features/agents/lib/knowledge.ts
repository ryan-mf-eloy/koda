import type { KnowledgeItem } from '@/domain';
import type { IntegrationBrand } from '@/design-system/brands';

/** Tools that can be connected as a knowledge source (each has a packaged logo). */
export const knowledgeSources = [
  'google-drive',
  'dropbox',
  'notion',
  'confluence',
  'github',
] as const satisfies readonly IntegrationBrand[];
export type KnowledgeSourceBrand = (typeof knowledgeSources)[number];

/** What a source calls the things you pick in it (an i18n key under `knowledge.connect.unit`). */
export const sourceUnit: Record<KnowledgeSourceBrand, 'folders' | 'pages' | 'repos'> = {
  'google-drive': 'folders',
  dropbox: 'folders',
  notion: 'pages',
  confluence: 'pages',
  github: 'repos',
};

/** The mock folders/pages each source offers (names live in i18n under `knowledge.connect.picks`). */
export const sourcePicks = [
  { id: 'specs', items: 18 },
  { id: 'research', items: 42 },
  { id: 'handbook', items: 27 },
  { id: 'notes', items: 64 },
] as const;
export type SourcePickId = (typeof sourcePicks)[number]['id'];

const SCHEME = 'source://';

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter += 1)}`;

/** Items added in this session; only these simulate indexing (fixtures stay as they are). */
const fresh = new Set<string>();
export const isFresh = (id: string) => fresh.has(id);
const markFresh = (item: KnowledgeItem): KnowledgeItem => {
  fresh.add(item.id);
  return item;
};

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

/**
 * A connected tool as one knowledge item. The brand and item count travel in `location`
 * (`source://<brand>?items=<n>`) until the domain has a field for them.
 */
export function sourceItem(
  brand: KnowledgeSourceBrand,
  picks: { name: string; items: number }[],
  now: string,
): KnowledgeItem {
  const items = picks.reduce((sum, pick) => sum + pick.items, 0);
  return markFresh({
    id: nextId('src'),
    kind: 'folder',
    name: picks.map((pick) => pick.name).join(', '),
    location: `${SCHEME}${brand}?items=${items}`,
    status: 'indexing',
    progress: 0.04,
    addedAt: now,
  });
}

export interface SourceInfo {
  brand: KnowledgeSourceBrand;
  items: number;
}

/** The source behind a knowledge item, or null for plain files and links. */
export function parseSource(item: Pick<KnowledgeItem, 'location'>): SourceInfo | null {
  if (!item.location.startsWith(SCHEME)) return null;
  const [brand = '', query = ''] = item.location.slice(SCHEME.length).split('?');
  if (!(knowledgeSources as readonly string[]).includes(brand)) return null;
  const items = Number(new URLSearchParams(query).get('items') ?? 0);
  return { brand: brand as KnowledgeSourceBrand, items: Number.isFinite(items) ? items : 0 };
}

/** Brands already connected among `items`. */
export function connectedSources(items: KnowledgeItem[]): Set<KnowledgeSourceBrand> {
  const brands = new Set<KnowledgeSourceBrand>();
  for (const item of items) {
    const source = parseSource(item);
    if (source) brands.add(source.brand);
  }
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
