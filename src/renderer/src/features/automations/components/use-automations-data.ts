import { useMemo } from 'react';
import type { Agent } from '@/domain';
import { isUnavailable, loadAgentViews, services, useResource } from '@/services';
import { useAutomationsStore } from '../store/automations-store';

/** Seeds the feature store once and loads the agents the screens show. */
export function useAutomationsData(): {
  ready: boolean;
  /** Desktop: automations are not on the Core yet ("Coming soon"). */
  unavailable: boolean;
  agents: Agent[];
  agentMap: Map<string, Agent>;
} {
  const load = useResource(async () => {
    const [automations, agents] = await Promise.all([
      services.automations.list(),
      loadAgentViews(),
    ]);
    useAutomationsStore.getState().seed(automations);
    return agents;
  }, []);
  const agents = useMemo(() => load.data ?? [], [load.data]);
  const agentMap = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);
  return { ready: load.status === 'ready', unavailable: isUnavailable(load), agents, agentMap };
}
