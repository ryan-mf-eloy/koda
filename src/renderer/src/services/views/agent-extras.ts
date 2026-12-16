import { create } from 'zustand';
import type { AgentActivity, AgentStats, Routine } from '@/domain';
import { agents as fixtureAgents } from '../../mocks/agents';
import { legacyEntityId } from '../legacy/fixture-ids';
import { KODA_TARGET } from '../target';

/** Web-only fixtures for routines and activity metrics that have no live owner yet. */
export interface AgentExtras {
  routines: Routine[];
  stats?: AgentStats;
  activity?: string;
  recentActivity: AgentActivity[];
  contextUsage?: number | null;
  workingCount?: number;
}

export const NO_EXTRAS: AgentExtras = {
  routines: [],
  recentActivity: [],
};

/** True where the extras have a source (the web demo); the desktop leaves them empty. */
export const AGENT_EXTRAS_SERVED = KODA_TARGET === 'web';

function fixtureExtras(coreId: string): AgentExtras {
  if (!AGENT_EXTRAS_SERVED) return NO_EXTRAS;
  const slug = legacyEntityId(coreId);
  const agent = fixtureAgents.find((row) => row.id === slug);
  if (!agent) return NO_EXTRAS;
  return {
    routines: agent.routines,

    ...(agent.stats ? { stats: agent.stats } : {}),
    ...(agent.activity ? { activity: agent.activity } : {}),
    recentActivity: agent.recentActivity,
    contextUsage: agent.contextUsage,
    workingCount: agent.workingCount,
  };
}

interface ExtrasState {
  /** Edits of this session, by contract agent id (web only). */
  edits: Record<string, Partial<AgentExtras>>;
}

export const useAgentExtrasStore = create<ExtrasState>(() => ({ edits: {} }));

/** The extras of one agent: fixtures (web) with this session's edits on top. */
export function agentExtras(
  coreId: string,
  edits: ExtrasState['edits'] = useAgentExtrasStore.getState().edits,
): AgentExtras {
  const own = edits[coreId];
  const base = fixtureExtras(coreId);
  return own ? { ...base, ...own } : base;
}

/** Records an edit of the extras (web only: the desktop has nowhere to keep them yet). */
export function setAgentExtras(coreId: string, changes: Partial<AgentExtras>): void {
  if (!AGENT_EXTRAS_SERVED) return;
  useAgentExtrasStore.setState((state) => ({
    edits: { ...state.edits, [coreId]: { ...state.edits[coreId], ...changes } },
  }));
}

/** Test helper: forget this session's edits. */
export function resetAgentExtras(): void {
  useAgentExtrasStore.setState({ edits: {} });
}
