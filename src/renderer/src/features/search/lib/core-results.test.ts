import { describe, expect, it } from 'vitest';
import type { SearchGroup } from '@/domain';
import { coreResultGroups, mergeCoreGroups, scopeUsesCore } from './core-results';
import type { ResultGroup, SearchItem } from './results';
import { GROUPS } from './scope';

const AGT = 'agt_01JM0CK0000000000000000NVA';
const CNV = 'cnv_01JM0CK0000000000000000LCH';

const core: SearchGroup[] = [
  {
    id: 'agents',
    total: 1,
    items: [
      {
        id: AGT,
        kind: 'agent',
        entityId: AGT,
        title: 'Nova',
        ranges: [[0, 2]],
        href: `/agents/${AGT}`,
        score: 9,
      },
    ],
  },
  {
    id: 'conversations',
    total: 7,
    items: [
      {
        id: CNV,
        kind: 'conversation',
        entityId: CNV,
        title: '#launch',
        ranges: [[1, 3]],
        href: `/chat/${CNV}`,
        score: 4,
      },
    ],
  },
];

const local: SearchItem = {
  id: 'agent:nova',
  group: 'agents',
  title: 'Nova',
  subtitle: 'Research',
  leading: { kind: 'status', status: 'idle' },
  href: '/agents/nova',
};

const context = {
  local: new Map([[local.id, local]]),
  agents: new Map(),
  entityId: (id: string) => (id === AGT ? 'nova' : id === CNV ? 'launch' : id),
  route: (href: string) => href.replace(AGT, 'nova').replace(CNV, 'launch'),
};

describe('search store reads search.query (L30 §5.9 row 20)', () => {
  it('maps Core hits to palette rows, reusing the local row and routing by the window id', () => {
    const groups = coreResultGroups(core, context);
    expect(groups.map((group) => group.id)).toEqual(['agents', 'conversations']);
    const [agent] = groups[0]?.items ?? [];
    expect(agent?.item.subtitle).toBe('Research');
    expect(agent?.item.href).toBe('/agents/nova');
    expect(agent?.ranges).toEqual([[0, 2]]);
    const [conversation] = groups[1]?.items ?? [];
    expect(conversation?.item.channel).toBe(true);
    expect(conversation?.item.href).toBe('/chat/launch');
    expect(groups[1]?.total).toBe(7);
  });

  it('replaces only the Core groups and keeps the palette order', () => {
    const settings: ResultGroup = { id: 'settings', items: [], total: 0 };
    const stale: ResultGroup = { id: 'agents', items: [], total: 3 };
    const merged = mergeCoreGroups([settings, stale], coreResultGroups(core, context), GROUPS);
    expect(merged.map((group) => group.id)).toEqual(['agents', 'conversations', 'settings']);
    expect(merged[0]?.total).toBe(1);
    expect(mergeCoreGroups([stale], undefined, GROUPS)).toEqual([stale]);
  });

  it('asks the Core only for scopes it indexes', () => {
    expect(scopeUsesCore(null)).toBe(true);
    expect(scopeUsesCore('agents')).toBe(true);
    expect(scopeUsesCore('settings')).toBe(false);
  });
});
