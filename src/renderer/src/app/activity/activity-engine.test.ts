import type { AgentMood } from '@/domain';
import type { AgentLive } from '@/shared/agents';
import { seededRandom } from '@/design-system/mascots';
import { createActivityEngine, type ActivityTiming, type LivePort } from './activity-engine';

const script = {
  work: { rune: ['Reading a.ts', 'Running tests', 'Editing a.ts'] },
  fallback: ['Reading messages'],
  thinking: ['Planning'],
  replying: ['Replying'],
};

const timing: Partial<ActivityTiming> = {
  step: [1000, 1000],
  speak: [1000, 1000],
  success: 4000,
  rest: [5000, 5000],
  wake: [2000, 2000],
  wakeChance: 1,
  retry: 500,
};

/** An in-memory live store that records every write. */
function fakePort() {
  const live = new Map<string, AgentLive>();
  const log: { id: string; mood: AgentMood | 'cleared'; activity?: string | null }[] = [];
  const port: LivePort = {
    get: (id) => live.get(id),
    set: (id, next) => {
      live.set(id, next);
      log.push({ id, mood: next.mood, activity: next.activity });
    },
    clear: (id) => {
      live.delete(id);
      log.push({ id, mood: 'cleared' });
    },
  };
  return { port, live, log };
}

const agents: { id: string; mood: AgentMood }[] = [
  { id: 'rune', mood: 'working' },
  { id: 'juno', mood: 'waiting' },
  { id: 'bolt', mood: 'error' },
  { id: 'sage', mood: 'sleeping' },
];

function setup(list = agents, overrides: Partial<ActivityTiming> = {}) {
  const { port, live, log } = fakePort();
  const engine = createActivityEngine({
    agents: list,
    script,
    port,
    random: seededRandom('activity'),
    timing: { ...timing, ...overrides },
  });
  return { engine, port, live, log };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('activity engine', () => {
  it('walks a busy agent through think → work → reply → done → rest, then again', () => {
    const { engine, log } = setup();
    engine.start();
    vi.advanceTimersByTime(40_000);
    const moods = log.filter((entry) => entry.id === 'rune').map((entry) => entry.mood);
    const first = moods.slice(0, moods.indexOf('idle') + 1);
    expect(first[0]).toBe('thinking');
    expect(first.slice(-3)).toEqual(['speaking', 'success', 'idle']);
    const working = first.slice(1, -3);
    expect(working.length).toBeGreaterThanOrEqual(2);
    expect(working.every((mood) => mood === 'working')).toBe(true);
    // The next round starts after the rest.
    expect(moods[first.length]).toBe('thinking');
    // Working lines come from the agent's own script, in order.
    const lines = log.filter((e) => e.id === 'rune' && e.mood === 'working').map((e) => e.activity);
    expect(lines.every((line) => script.work.rune.includes(line ?? ''))).toBe(true);
    engine.stop();
  });

  it('never touches waiting, error or sleeping agents', () => {
    const { engine, log } = setup();
    engine.start();
    vi.advanceTimersByTime(120_000);
    expect(log.some((entry) => ['juno', 'bolt', 'sage'].includes(entry.id))).toBe(false);
    engine.stop();
  });

  it('leaves an agent alone while someone else drives it, then picks it up again', () => {
    const { engine, live, log } = setup();
    engine.start();
    vi.advanceTimersByTime(600);
    const chat: AgentLive = { mood: 'speaking', activity: null };
    live.set('rune', chat);
    const before = log.length;
    vi.advanceTimersByTime(10_000);
    expect(live.get('rune')).toBe(chat);
    expect(log.length).toBe(before);
    live.delete('rune');
    vi.advanceTimersByTime(1_000);
    expect(log.length).toBeGreaterThan(before);
    expect(live.get('rune')?.mood).toBe('thinking');
    engine.stop();
  });

  it('lets an agent rest after someone else leaves it resting, then resumes its rounds', () => {
    const { engine, live, log } = setup();
    engine.start();
    vi.advanceTimersByTime(600);
    live.set('rune', { mood: 'speaking', activity: null });
    vi.advanceTimersByTime(1_000);
    // The chat finishes: success, which the engine may take over from without a jump.
    const done: AgentLive = { mood: 'success', activity: null };
    live.set('rune', done);
    const before = log.length;
    vi.advanceTimersByTime(1_000);
    expect(live.get('rune')).toBe(done);
    expect(log.length).toBe(before);
    // After a rest the next round starts.
    vi.advanceTimersByTime(5_000);
    expect(live.get('rune')?.mood).toBe('thinking');
    engine.stop();
  });

  it('schedules nothing while the document is hidden', () => {
    const { engine, log } = setup();
    engine.setHidden(true);
    engine.start();
    vi.advanceTimersByTime(60_000);
    expect(log).toHaveLength(0);
    engine.setHidden(false);
    vi.advanceTimersByTime(1_000);
    expect(log.length).toBeGreaterThan(0);
    const count = log.length;
    engine.setHidden(true);
    vi.advanceTimersByTime(60_000);
    expect(log).toHaveLength(count);
    engine.stop();
  });

  it('settles success to idle after about four seconds and wakes idle agents for one round', () => {
    const { engine, live, log } = setup(
      [
        { id: 'pixel', mood: 'success' },
        { id: 'echo', mood: 'idle' },
      ],
      { wake: [10_000, 10_000] },
    );
    engine.start();
    vi.advanceTimersByTime(3_900);
    expect(live.get('pixel')).toBeUndefined();
    vi.advanceTimersByTime(200);
    expect(live.get('pixel')?.mood).toBe('idle');
    vi.advanceTimersByTime(6_000);
    // At 10s one of them wakes for a round: think, work, reply, done, back to rest.
    const woken = log.find((entry) => entry.mood === 'thinking')?.id;
    expect(woken).toBeDefined();
    vi.advanceTimersByTime(60_000);
    const round = log.filter((entry) => entry.id === woken).map((entry) => entry.mood);
    const start = round.indexOf('thinking');
    expect(round.slice(start, start + 2)).toEqual(['thinking', 'working']);
    expect(round).toContain('speaking');
    expect(round).toContain('success');
    // An idle agent hands back to its record; one that was 'success' settles to idle.
    expect(['cleared', 'idle']).toContain(round.at(-1));
    engine.stop();
  });

  it('hands every agent back when stopped', () => {
    const { engine, live } = setup();
    engine.start();
    vi.advanceTimersByTime(3_000);
    expect(live.get('rune')).toBeDefined();
    engine.stop();
    expect(live.get('rune')).toBeUndefined();
    vi.advanceTimersByTime(60_000);
    expect(live.size).toBe(0);
  });
});
