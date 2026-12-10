import { useEffect } from 'react';
import { services, useResource } from '@/services';
import { useAgentLiveStore } from '@/shared/agents';
import { startupParam } from '@/shared/lib/platform';
import { createActivityEngine, type LivePort } from './activity-engine';

/** `?live=off` turns the simulator off (e2e, screenshots): agents then keep their stored moods. */
export function simulatorEnabled(): boolean {
  return startupParam('live') !== 'off';
}

const livePort: LivePort = {
  get: (agentId) => useAgentLiveStore.getState().live[agentId],
  set: (agentId, live) => useAgentLiveStore.getState().setLive(agentId, live),
  clear: (agentId) => useAgentLiveStore.getState().clearLive(agentId),
};

/** Runs the activity simulator for the served agents while the window is visible. */
export function useActivitySimulator(enabled = simulatorEnabled()): void {
  const agents = useResource(() => services.agents.list(), []);
  const script = useResource(() => services.agents.activityScript(), []);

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
