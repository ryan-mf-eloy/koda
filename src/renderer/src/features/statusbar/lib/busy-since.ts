import type { ID } from '@/domain';
import { isBusyMood, useAgentLiveStore } from '@/shared/agents';
import { clockNow } from '@/shared/live';

/** When each agent's live state last turned busy, so "running for" restarts with each run. */
const since = new Map<ID, number>();

useAgentLiveStore.subscribe((state, previous) => {
  const ids = new Set([...Object.keys(state.live), ...Object.keys(previous.live)]);
  for (const id of ids) {
    const now = state.live[id];
    const before = previous.live[id];
    const busy = now !== undefined && isBusyMood(now.mood);
    const wasBusy = before !== undefined && isBusyMood(before.mood);
    if (busy && !wasBusy) since.set(id, clockNow());
    else if (!busy) since.delete(id);
  }
});

/** Start of the agent's current live run, if the live store has seen it start. */
export function busySince(agentId: ID): number | undefined {
  return since.get(agentId);
}
