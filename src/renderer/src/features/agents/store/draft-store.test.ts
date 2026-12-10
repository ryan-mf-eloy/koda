import { beforeAll, describe, expect, it } from 'vitest';
import type { Agent } from '@/domain';
import { services } from '@/services';
import { agentIdFor, mergeAgents } from './agents-store';
import { changedKeys, createDraftStore, dirtySections, isDirty } from './draft-store';

let agents: Agent[] = [];
let nova: Agent;
beforeAll(async () => {
  agents = await services.agents.list();
  nova = agents[0]!;
});

describe('draft store', () => {
  it('starts clean', () => {
    const store = createDraftStore(nova);
    expect(isDirty(store.getState())).toBe(false);
    expect(dirtySections(store.getState()).size).toBe(0);
  });

  it('tracks changed fields and the sections they belong to', () => {
    const store = createDraftStore(nova);
    store.getState().set('name', 'Nova 2');
    store.getState().set('temperature', 0.2);
    expect(isDirty(store.getState())).toBe(true);
    expect(changedKeys(store.getState()).sort()).toEqual(['name', 'temperature']);
    expect([...dirtySections(store.getState())].sort()).toEqual(['identity', 'model']);
  });

  it('is clean again when an edit is reverted by hand', () => {
    const store = createDraftStore(nova);
    store.getState().set('effort', 'low');
    store.getState().set('effort', nova.effort);
    expect(isDirty(store.getState())).toBe(false);
  });

  it('compares nested values structurally', () => {
    const store = createDraftStore(nova);
    store.getState().update((draft) => ({ ...draft, permissions: { ...draft.permissions } }));
    expect(isDirty(store.getState())).toBe(false);
    store.getState().update((draft) => ({
      ...draft,
      permissions: { ...draft.permissions, canPublish: true },
    }));
    expect([...dirtySections(store.getState())]).toEqual(['permissions']);
  });

  it('discard restores the saved state; commit makes the draft the new baseline', () => {
    const store = createDraftStore(nova);
    store.getState().set('role', 'Lead');
    store.getState().discard();
    expect(store.getState().draft.role).toBe(nova.role);

    store.getState().set('role', 'Lead');
    const saved = store.getState().commit();
    expect(saved.role).toBe('Lead');
    expect(isDirty(store.getState())).toBe(false);
    store.getState().discard();
    expect(store.getState().draft.role).toBe('Lead');
  });
});

describe('agents store helpers', () => {
  it('merges created, saved and removed agents', () => {
    const extra: Agent = { ...nova, id: 'iris', name: 'Iris' };
    const merged = mergeAgents(agents, {
      created: [extra],
      saved: { rune: { ...agents[1]!, role: 'Staff engineer' } },
      removed: ['sage'],
    });
    expect(merged.map((agent) => agent.id)).toEqual([
      'nova',
      'rune',
      'echo',
      'juno',
      'pixel',
      'bolt',
      'iris',
    ]);
    expect(merged[1]!.role).toBe('Staff engineer');
  });
  it('derives unique ids from names', () => {
    expect(agentIdFor('Nova', ['nova'])).toBe('nova-2');
    expect(agentIdFor('Ação Rápida!', [])).toBe('acao-rapida');
    expect(agentIdFor('   ', [])).toBe('agent');
  });
  it('applies immediate changes to both the saved state and the draft', () => {
    const store = createDraftStore(nova);
    store.getState().set('name', 'Nova 2');
    store.getState().apply((agent) => ({ ...agent, artifacts: agent.artifacts.slice(1) }));
    const state = store.getState();
    expect(state.original.artifacts).toHaveLength(nova.artifacts.length - 1);
    expect(state.draft.artifacts).toHaveLength(nova.artifacts.length - 1);
    expect(changedKeys(state)).toEqual(['name']);
  });
});
