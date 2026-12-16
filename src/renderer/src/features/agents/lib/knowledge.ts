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
  'gitlab',
  'bitbucket',
] as const satisfies readonly (KnowledgeSourceBrand & IntegrationBrand)[];

export function normalizeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function fileItem(file: { name: string; size: number }, now: string): KnowledgeItem {
  return {
    id: crypto.randomUUID(),
    kind: 'file',
    name: file.name,
    location: file.name,
    sizeBytes: file.size,
    status: 'indexing',
    addedAt: now,
  };
}

export function linkItem(url: string, now: string): KnowledgeItem {
  return {
    id: crypto.randomUUID(),
    kind: 'link',
    name: url.replace(/^https?:\/\//i, ''),
    location: url,
    status: 'indexing',
    addedAt: now,
  };
}

/** Brands already connected among `items`. */
export function connectedSources(items: KnowledgeItem[]): Set<KnowledgeSourceBrand> {
  const brands = new Set<KnowledgeSourceBrand>();
  for (const item of items) if (item.source) brands.add(item.source.brand);
  return brands;
}
