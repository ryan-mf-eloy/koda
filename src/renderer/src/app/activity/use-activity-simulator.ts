import { useEffect, useMemo, useRef } from 'react';
import { services, useAgentViews, useResource, type AgentView } from '@/services';
import { useAgentLiveStore } from '@/shared/agents';
import { liveUpdatesEnabled } from '@/shared/live';
import { createActivityEngine, type LivePort } from './activity-engine';

/** `?live=off` turns the simulator off (e2e, screenshots): agents then keep their stored moods. */
export function simulatorEnabled(): boolean {
  return liveUpdatesEnabled();
}

const livePort: LivePort = {
  get: (agentId) => useAgentLiveStore.getState().live[agentId],
  set: (agentId, live) => useAgentLiveStore.getState().setLive(agentId, live),
  clear: (agentId) => useAgentLiveStore.getState().clearLive(agentId),
};

/** Runs the activity simulator for the served agents while the window is visible. */
export function useActivitySimulator(enabled = simulatorEnabled()): void {
  const list = useAgentViews();
  const script = useResource(() => services.agents.activityScript(), []);
  // Restart only when the set of agents changes, not on every edit of one.
  const latest = useRef<AgentView[] | undefined>(undefined);
  latest.current = list.data;
  const ids = list.data?.map((agent) => agent.id).join(',');
  const agents = useMemo(() => ({ data: ids === undefined ? undefined : latest.current }), [ids]);

  useEffect(() => {
    if (!enabled || !agents.data || !script.data) return;
    const engine = createActivityEngine({
      agents: agents.data,
      script: script.data,
      port: livePort,
      random: Math.random,
    });
    const sync = () => engine.setHidden(document.hidden);
    sync();
    engine.start();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      engine.stop();
    };
  }, [enabled, agents.data, script.data]);
}
