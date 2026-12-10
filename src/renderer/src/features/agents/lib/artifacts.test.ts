import { beforeAll, describe, expect, it } from 'vitest';
import type { Agent } from '@/domain';
import { services } from '@/services';
import {
  columnName,
  formatArtifactDate,
  neighbour,
  originPath,
  presentTypes,
  queryArtifacts,
  removeArtifacts,
  restoreRemoved,
  totalSize,
} from './artifacts';
import { storageStatus, totalOf } from './storage';

let agents: Agent[] = [];
let nova: Agent;
beforeAll(async () => {
  agents = await services.agents.list();
  nova = agents.find((agent) => agent.id === 'nova')!;
});

describe('artifact queries', () => {
  it('filters by type without mutating the list', () => {
    const before = nova.artifacts.map((item) => item.id);
    const sheets = queryArtifacts(nova.artifacts, { type: 'sheet' });
    expect(sheets.length).toBeGreaterThan(0);
    expect(sheets.every((item) => item.type === 'sheet')).toBe(true);
    expect(nova.artifacts.map((item) => item.id)).toEqual(before);
  });

  it('searches title and summary ignoring case and accents', () => {
    const [first] = nova.artifacts;
    const found = queryArtifacts(nova.artifacts, { search: first!.title.toUpperCase() });
    expect(found.map((item) => item.id)).toContain(first!.id);
    expect(queryArtifacts(nova.artifacts, { search: 'zzzz-nothing' })).toEqual([]);
  });

  it('sorts by size, name and most recent', () => {
    const bySize = queryArtifacts(nova.artifacts, { sort: 'size' });
    for (let i = 1; i < bySize.length; i++) {
      expect(bySize[i - 1]!.sizeBytes).toBeGreaterThanOrEqual(bySize[i]!.sizeBytes);
    }
    const byName = queryArtifacts(nova.artifacts, { sort: 'name' }).map((item) => item.title);
    expect(byName).toEqual([...byName].sort((a, b) => a.localeCompare(b)));
    const byDate = queryArtifacts(nova.artifacts, { sort: 'updated' }).map(
      (item) => item.updatedAt,
    );
    expect(byDate).toEqual([...byDate].sort().reverse());
  });

  it('lists only the types present', () => {
    const types = presentTypes(nova.artifacts);
    expect(new Set(types)).toEqual(new Set(nova.artifacts.map((item) => item.type)));
  });
});

describe('deleting artifacts', () => {
  it('removes them and lowers storage usage by their size', () => {
    const ids = nova.artifacts.slice(0, 2).map((item) => item.id);
    const freed = totalSize(nova.artifacts.slice(0, 2));
    const { agent, removed } = removeArtifacts(nova, ids);
    expect(agent.artifacts.map((item) => item.id)).not.toContain(ids[0]);
    expect(agent.artifacts).toHaveLength(nova.artifacts.length - 2);
    expect(agent.storage.usedBytes).toBe(nova.storage.usedBytes - freed);
    expect(removed.items).toHaveLength(2);
  });

  it('undo puts them back in place and restores usage', () => {
    const id = nova.artifacts[2]!.id;
    const { agent, removed } = removeArtifacts(nova, [id]);
    const restored = restoreRemoved(agent, removed);
    expect(restored.artifacts.map((item) => item.id)).toEqual(
      nova.artifacts.map((item) => item.id),
    );
    expect(restored.storage.usedBytes).toBe(nova.storage.usedBytes);
    expect(restoreRemoved(restored, removed).storage.usedBytes).toBe(nova.storage.usedBytes);
  });

  it('can bring a full agent back under its limit', () => {
    const pixel = agents.find((agent) => agent.id === 'pixel')!;
    expect(storageStatus(pixel.storage)).toBe('full');
    const { agent } = removeArtifacts(
      pixel,
      pixel.artifacts.map((item) => item.id),
    );
    expect(agent.storage.usedBytes).toBeLessThan(pixel.storage.usedBytes);
  });
});

describe('viewer helpers', () => {
  it('steps through a list and wraps around', () => {
    const list = nova.artifacts;
    expect(neighbour(list, list[0]!.id, 1)!.id).toBe(list[1]!.id);
    expect(neighbour(list, list[0]!.id, -1)!.id).toBe(list[list.length - 1]!.id);
    expect(neighbour([list[0]!], list[0]!.id, 1)).toBeUndefined();
  });

  it('names spreadsheet columns', () => {
    expect(columnName(0)).toBe('A');
    expect(columnName(25)).toBe('Z');
    expect(columnName(26)).toBe('AA');
    expect(columnName(701)).toBe('ZZ');
  });

  it('links back to the conversation or task', () => {
    expect(originPath({ origin: { kind: 'conversation', id: 'launch', label: '#launch' } })).toBe(
      '/chat/launch',
    );
    expect(originPath({ origin: { kind: 'task', id: 'task-1', label: 'KODA-44' } })).toBe(
      '/tasks/task-1',
    );
    expect(originPath({})).toBeUndefined();
  });

  it('shows time today, a short date this year and the year before', () => {
    const now = new Date(2026, 11, 10, 15, 0);
    expect(formatArtifactDate(new Date(2026, 11, 10, 9, 5).toISOString(), now)).toMatch(/\b9:05/);
    expect(formatArtifactDate(new Date(2026, 11, 8).toISOString(), now)).toBe('Dec 8');
    expect(formatArtifactDate(new Date(2025, 11, 8).toISOString(), now)).toBe('Dec 8, 2025');
  });
});

describe('mock storage', () => {
  it('covers ok, near, full and unlimited agents with consistent totals', () => {
    const statuses = new Set(agents.map((agent) => storageStatus(agent.storage)));
    expect(statuses).toEqual(new Set(['ok', 'near', 'full']));
    expect(agents.some((agent) => agent.storage.limitBytes === null)).toBe(true);
    for (const agent of agents) {
      expect(agent.storage.usedBytes).toBe(totalOf(agent.storage.breakdown));
      expect(agent.storage.breakdown.artifacts).toBeGreaterThanOrEqual(totalSize(agent.artifacts));
    }
  });
});
