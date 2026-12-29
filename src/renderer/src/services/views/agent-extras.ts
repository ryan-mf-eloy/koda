import type { AgentActivity, AgentStats } from '@/domain';
import { agents as fixtureAgents } from '../../mocks/agents';
import { legacyEntityId } from '../legacy/fixture-ids';
import { KODA_TARGET } from '../target';

/** Web-only fixtures for activity metrics that have no live owner yet. */
export interface AgentExtras {
  stats?: AgentStats;
  activity?: string;
  recentActivity: AgentActivity[];
  contextUsage?: number | null;
  workingCount?: number;
}

export const NO_EXTRAS: AgentExtras = {
  recentActivity: [],
};

/** True where the extras have a source (the web demo); the desktop leaves them empty. */
export const AGENT_EXTRAS_SERVED = KODA_TARGET === 'web';

/** The extras of one agent: the fixtures of the web demo, nothing in the desktop. */
export function agentExtras(coreId: string): AgentExtras {
  if (!AGENT_EXTRAS_SERVED) return NO_EXTRAS;
  const slug = legacyEntityId(coreId);
  const agent = fixtureAgents.find((row) => row.id === slug);
  if (!agent) return NO_EXTRAS;
  return {
    ...(agent.stats ? { stats: agent.stats } : {}),
    ...(agent.activity ? { activity: agent.activity } : {}),
    recentActivity: agent.recentActivity,
    contextUsage: agent.contextUsage,
    workingCount: agent.workingCount,
  };
}
