import { beforeEach, describe, expect, it } from 'vitest';
import { resolveAgentLive, useAgentLiveStore } from './live-store';

const agent = { id: 'a1', mood: 'idle' as const, activity: 'Waiting' };

describe('agent live store', () => {
  beforeEach(() => useAgentLiveStore.getState().reset());

  it('falls back to the stored record', () => {
    expect(resolveAgentLive(agent, undefined)).toEqual({ mood: 'idle', activity: 'Waiting' });
  });

  it('overrides mood and keeps, replaces or clears the activity', () => {
    expect(resolveAgentLive(agent, { mood: 'working' }).activity).toBe('Waiting');
    expect(resolveAgentLive(agent, { mood: 'working', activity: 'Reading' }).activity).toBe(
      'Reading',
    );
    expect(resolveAgentLive(agent, { mood: 'speaking', activity: null }).activity).toBeUndefined();
  });

  it('sets and clears one agent without touching others', () => {
    const { setLive, clearLive } = useAgentLiveStore.getState();
    setLive('a1', { mood: 'working' });
    setLive('a2', { mood: 'thinking' });
    clearLive('a1');
    expect(useAgentLiveStore.getState().live).toEqual({ a2: { mood: 'thinking' } });
  });
});
