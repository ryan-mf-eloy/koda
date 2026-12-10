import { create } from 'zustand';
import type { Agent } from '@/domain';

/**
 * Local changes on top of the agents served by `services.agents` — created, saved, archived
 * and deleted agents. Lives for the session only (mock phase).
 */
interface AgentsState {
  created: Agent[];
  saved: Record<string, Agent>;
  removed: string[];
  paused: string[];
  create: (agent: Agent) => void;
  save: (agent: Agent) => void;
  remove: (id: string) => void;
  togglePaused: (id: string) => void;
}

export const useAgentsStore = create<AgentsState>((set) => ({
  created: [],
  saved: {},
  removed: [],
  paused: [],
  create: (agent) => set((state) => ({ created: [...state.created, agent] })),
  save: (agent) => set((state) => ({ saved: { ...state.saved, [agent.id]: agent } })),
  remove: (id) => set((state) => ({ removed: [...state.removed, id] })),
  togglePaused: (id) =>
    set((state) => ({
      paused: state.paused.includes(id)
        ? state.paused.filter((other) => other !== id)
        : [...state.paused, id],
    })),
}));

/** Served agents + local changes, in display order (created ones last). */
export function mergeAgents(
  base: Agent[],
  local: Pick<AgentsState, 'created' | 'saved' | 'removed'>,
): Agent[] {
  return [...base, ...local.created.filter((agent) => !base.some((b) => b.id === agent.id))]
    .filter((agent) => !local.removed.includes(agent.id))
    .map((agent) => local.saved[agent.id] ?? agent);
}

/** A unique id for a new agent, derived from its name. */
export function agentIdFor(name: string, taken: string[]): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'agent';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}
