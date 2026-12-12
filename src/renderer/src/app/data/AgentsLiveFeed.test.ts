import { afterEach, describe, expect, it } from 'vitest';
import { useAgentLiveStore } from '@/shared/agents';
import { applyAgentLiveItems } from './AgentsLiveFeed';

const item = (agentId: string, mood: string, seq = 1) => ({
  seq,
  agentId,
  mood,
  activity: null,
  workingCount: mood === 'idle' ? 0 : 1,
  contextUsage: null,
});

afterEach(() => {
  useAgentLiveStore.getState().reset();
});

describe('AgentsLiveFeed (L30 §5.7, §5.9 row 28)', () => {
  it('writes agents.live items to the live store', () => {
    applyAgentLiveItems([item('agt_01JM0CK0000000000000000001', 'working')]);
    expect(useAgentLiveStore.getState().live['agt_01JM0CK0000000000000000001']).toEqual({
      mood: 'working',
      activity: null,
    });
  });

  it('follows every agent, one entry each, and the latest item wins', () => {
    applyAgentLiveItems([item('agt_a', 'speaking'), item('agt_b', 'thinking')]);
    applyAgentLiveItems([item('agt_a', 'idle', 2)]);
    const live = useAgentLiveStore.getState().live;
    expect(live['agt_a']?.mood).toBe('idle');
    expect(live['agt_b']?.mood).toBe('thinking');
  });

  it('skips a malformed item', () => {
    applyAgentLiveItems([{ seq: 1 }, null, 'x']);
    expect(useAgentLiveStore.getState().live).toEqual({});
  });
});
