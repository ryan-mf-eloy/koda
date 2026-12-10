import type { Integration } from '@/domain';
import { categoryCounts, filterIntegrations } from './filter';

const make = (
  id: string,
  category: Integration['category'],
  status: Integration['status'] = 'available',
  popular = false,
): Integration => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  brand: id,
  category,
  description: id,
  status,
  scopes: [],
  agentIds: [],
  popular,
});

const list = [
  make('github', 'code', 'connected', true),
  make('gitlab', 'code'),
  make('slack', 'communication', 'connected'),
  make('gmail', 'communication', 'needs-attention'),
  make('figma', 'design'),
];

describe('filterIntegrations', () => {
  it('returns everything on All, popular first then by name', () => {
    const result = filterIntegrations(list, { tab: 'all', category: 'all', query: '' });
    expect(result.map((item) => item.id)).toEqual(['github', 'figma', 'gitlab', 'gmail', 'slack']);
  });

  it('keeps connected and needs-attention on the Connected tab', () => {
    const result = filterIntegrations(list, { tab: 'connected', category: 'all', query: '' });
    expect(result.map((item) => item.id).sort()).toEqual(['github', 'gmail', 'slack']);
  });

  it('combines category and search', () => {
    expect(
      filterIntegrations(list, { tab: 'all', category: 'code', query: 'lab' }).map((i) => i.id),
    ).toEqual(['gitlab']);
    expect(filterIntegrations(list, { tab: 'all', category: 'design', query: 'git' })).toEqual([]);
  });

  it('combines tab, category and search', () => {
    const result = filterIntegrations(list, { tab: 'connected', category: 'code', query: 'GIT' });
    expect(result.map((item) => item.id)).toEqual(['github']);
  });

  it('ignores surrounding whitespace in the query', () => {
    expect(
      filterIntegrations(list, { tab: 'all', category: 'all', query: '  figma ' }),
    ).toHaveLength(1);
  });
});

describe('categoryCounts', () => {
  it('counts per category for the current tab and search', () => {
    const counts = categoryCounts(list, { tab: 'all', query: '' });
    expect(counts).toMatchObject({ all: 5, code: 2, communication: 2, design: 1, data: 0 });
  });

  it('applies the tab and search but not the selected category', () => {
    const counts = categoryCounts(list, { tab: 'connected', query: 'g' });
    expect(counts).toMatchObject({ all: 2, code: 1, communication: 1, design: 0 });
  });
});
