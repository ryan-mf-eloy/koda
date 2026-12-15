import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockCore, fixtureId } from '..';

const core = () => createMockCore({ params: new URLSearchParams('live=off') });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('mock search.query (L25 §3.1)', () => {
  it('finds an agent by title with highlight ranges', async () => {
    const out = await core().client.search.query({ q: 'nov' });
    const agents = out.groups.find((group) => group.id === 'agents');
    const hit = agents?.items.find((item) => item.entityId === fixtureId('agt', 'nova'));
    expect(hit?.ranges.length).toBeGreaterThan(0);
  });

  it('keeps an unscoped group to five hits and scopes with a prefix', async () => {
    const out = await core().client.search.query({ q: 'a' });
    for (const group of out.groups) expect(group.items.length).toBeLessThanOrEqual(5);
    const scoped = await core().client.search.query({ q: '@a' });
    expect(scoped.groups.every((group) => group.id === 'agents')).toBe(true);
  });
});
