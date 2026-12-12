import { create } from 'zustand';
import type {
  AgentActivity,
  AgentStats,
  Artifact,
  KnowledgeItem,
  MemoryEntry,
  Routine,
  Skill,
  StorageBreakdown,
} from '@/domain';
import { agents as fixtureAgents } from '../../mocks/agents';
import { legacyEntityId } from '../legacy/fixture-ids';
import { KODA_TARGET } from '../target';

/**
 * The parts of the screens' `Agent` view that later milestones own (L10 header): memory (L11, M4),
 * knowledge (L13, M4), own skills (L12, M4), routines (L18, M7), artifacts (L14, M4), storage
 * usage (L02, M4), stats (L21, M8) and the run-derived activity line (L06, M3).
 *
 * The desktop has no source for them yet: they are empty or unknown, and the screens show their
 * existing empty states (AGENTS.md rule 12). The web target keeps the fixtures of the legacy mock
 * for its demo, by fixture slug, plus this session's edits to them.
 */
export interface AgentExtras {
  memory: MemoryEntry[];
  knowledge: KnowledgeItem[];
  skills: Skill[];
  routines: Routine[];
  artifacts: Artifact[];
  /** Storage usage; absent while unknown. */
  usage?: { usedBytes: number; breakdown: StorageBreakdown; lastCleanedAt?: string };
  stats?: AgentStats;
  activity?: string;
  recentActivity: AgentActivity[];
  contextUsage?: number | null;
  workingCount?: number;
}

export const NO_EXTRAS: AgentExtras = {
  memory: [],
  knowledge: [],
  skills: [],
  routines: [],
  artifacts: [],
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
    memory: agent.memory,
    knowledge: agent.knowledge,
    skills: agent.skills,
    routines: agent.routines,
    artifacts: agent.artifacts,
    usage: {
      usedBytes: agent.storage.usedBytes,
      breakdown: agent.storage.breakdown,
      ...(agent.storage.lastCleanedAt ? { lastCleanedAt: agent.storage.lastCleanedAt } : {}),
    },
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
