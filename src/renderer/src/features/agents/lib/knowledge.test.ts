import { describe, expect, it } from 'vitest';
import {
  advanceIndexing,
  connectedSources,
  fileItem,
  forgetFresh,
  isFresh,
  linkItem,
  normalizeUrl,
  reindex,
  sourceItem,
} from './knowledge';

const now = '2026-12-10T00:00:00Z';

describe('knowledge items', () => {
  it('normalizes links', () => {
    expect(normalizeUrl('  ')).toBeNull();
    expect(normalizeUrl('docs.acme.dev')).toBe('https://docs.acme.dev');
    expect(normalizeUrl('http://acme.dev/x')).toBe('http://acme.dev/x');
  });

  it('creates files and links that start indexing and are marked as fresh', () => {
    const file = fileItem({ name: 'brief.pdf', size: 2048 }, now);
    const link = linkItem('https://acme.dev/guide', now);
    expect(file).toMatchObject({ kind: 'file', sizeBytes: 2048, status: 'indexing' });
    expect(link).toMatchObject({ kind: 'link', name: 'acme.dev/guide', status: 'indexing' });
    expect(file.id).not.toBe(link.id);
    expect(isFresh(file.id) && isFresh(link.id)).toBe(true);
    expect(file.source).toBeUndefined();
  });

  it('describes a connected source in its own field', () => {
    const item = sourceItem(
      'google-drive',
      [
        { name: 'Specs', items: 18 },
        { name: 'Notes', items: 4 },
      ],
      now,
    );
    expect(item.name).toBe('Specs, Notes');
    expect(item.source).toEqual({ brand: 'google-drive', itemCount: 22, sync: 'daily' });
    expect(item.location).toBe('https://drive.google.com');
    expect(sourceItem('sharepoint', [{ name: 'Handbook', items: 27 }], now).source?.brand).toBe(
      'sharepoint',
    );
    expect([...connectedSources([item, linkItem('https://a.dev', now)])]).toEqual(['google-drive']);
  });

  it('advances indexing until the item is ready', () => {
    const item = { ...linkItem('https://a.dev', now), progress: 0.9 };
    const step = advanceIndexing(item, 0.05);
    expect(step.status).toBe('indexing');
    expect(step.progress).toBeCloseTo(0.95);
    expect(advanceIndexing(step, 0.1)).toMatchObject({ status: 'indexed', progress: undefined });
    const failed = { ...item, status: 'failed' as const };
    expect(advanceIndexing(failed, 0.5)).toBe(failed);
  });

  it('sends a failed item back to indexing and forgets ids it no longer simulates', () => {
    const item = linkItem('https://b.dev', now);
    forgetFresh(item.id);
    expect(isFresh(item.id)).toBe(false);
    const retried = reindex({ ...item, status: 'failed' });
    expect(retried).toMatchObject({ status: 'indexing', progress: 0.05 });
    expect(isFresh(item.id)).toBe(true);
  });
});
