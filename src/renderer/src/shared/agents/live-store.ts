import { create } from 'zustand';
import type { AgentMood, ID } from '@/domain';

/** What an agent is doing right now, when it differs from its stored record. */
export interface AgentLive {
  mood: AgentMood;
  /** One line on the current activity. `undefined` keeps the stored line; `null` clears it. */
  activity?: string | null;
}

interface AgentLiveState {
  live: Record<ID, AgentLive>;
  /** Sets the live state of one agent. */
  setLive: (agentId: ID, next: AgentLive) => void;
  /** Drops the live state so the agent shows its stored mood again. */
  clearLive: (agentId: ID) => void;
  reset: () => void;
}

/** Live mood and activity per agent. Every avatar reads it, so one write animates the agent everywhere. */
export const useAgentLiveStore = create<AgentLiveState>((set) => ({
  live: {},
  setLive: (agentId, next) => set((state) => ({ live: { ...state.live, [agentId]: next } })),
  clearLive: (agentId) =>
    set((state) => {
      if (!(agentId in state.live)) return state;
      const { [agentId]: _removed, ...rest } = state.live;
      return { live: rest };
    }),
  reset: () => set({ live: {} }),
}));

interface LiveSource {
  id: ID;
  mood: AgentMood;
  activity?: string;
}

/** Resolves an agent's current mood and activity: the live state when there is one, else the record. */
export function resolveAgentLive(agent: LiveSource, live: AgentLive | undefined) {
  if (!live) return { mood: agent.mood, activity: agent.activity };
  const activity = live.activity === undefined ? agent.activity : (live.activity ?? undefined);
  return { mood: live.mood, activity };
}

/** Current mood and activity of an agent, following the live store. */
export function useAgentLive(agent: LiveSource) {
  const live = useAgentLiveStore((state) => state.live[agent.id]);
  return resolveAgentLive(agent, live);
}

/** Current mood only (cheaper selector for avatars). */
export function useAgentMood(agent: Pick<LiveSource, 'id' | 'mood'>): AgentMood {
  return useAgentLiveStore((state) => state.live[agent.id]?.mood ?? agent.mood);
}
