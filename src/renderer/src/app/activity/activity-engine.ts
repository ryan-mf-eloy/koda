import type { AgentMood, ID } from '@/domain';
import type { AgentLive } from '@/shared/agents';
import type { AgentActivityScript } from '@/services';

/**
 * Activity simulator: while the app runs on mock data, agents the data marks as busy walk through
 * plausible work (think → work on a few things → reply → done → rest → again) and idle agents
 * wake up now and then for one round. It writes to the live store through a port, so every avatar
 * and status line follows. Pure apart from timers, so tests drive it with fake timers.
 */

/** The parts of an agent the simulator reads. */
export interface SimAgent {
  id: ID;
  mood: AgentMood;
}

/** Where the simulator reads and writes live states (the live store in the app). */
export interface LivePort {
  get: (agentId: ID) => AgentLive | undefined;
  set: (agentId: ID, live: AgentLive) => void;
  clear: (agentId: ID) => void;
}

/** Durations in ms; ranges are jittered with the engine's random source. */
export interface ActivityTiming {
  /** One thinking or working step. */
  step: readonly [number, number];
  /** Replying. */
  speak: readonly [number, number];
  /** How long `success` shows before the agent goes idle. */
  success: number;
  /** Rest between two rounds of an agent that is busy by nature. */
  rest: readonly [number, number];
  /** Time between chances for an idle agent to wake up. */
  wake: readonly [number, number];
  /** Chance that a wake-up time actually wakes someone. */
  wakeChance: number;
  /** How often to look again at an agent someone else (the chat) is driving. */
  retry: number;
}

/**
 * Calm on purpose: a sidebar of agents should feel alive at a glance, never busy. Steps are long
 * enough that a change reads as news, and agents rest between rounds.
 */
export const defaultTiming: ActivityTiming = {
  step: [4500, 8500],
  speak: [2600, 4000],
  success: 3200,
  rest: [12000, 24000],
  wake: [20000, 40000],
  wakeChance: 0.5,
  retry: 3000,
};

export interface ActivityEngineOptions {
  agents: SimAgent[];
  script: AgentActivityScript;
  port: LivePort;
  random: () => number;
  timing?: Partial<ActivityTiming>;
}

export interface ActivityEngine {
  start: () => void;
  /** Stops every timer and hands back the agents it was animating. */
  stop: () => void;
  /** While hidden nothing is scheduled; on return every agent picks up again. */
  setHidden: (hidden: boolean) => void;
}

/** Moods the simulator plays itself. Agents stored in any other mood are left alone. */
const RESIDENT: ReadonlySet<AgentMood> = new Set(['thinking', 'working', 'speaking']);
const VISITOR: ReadonlySet<AgentMood> = new Set(['idle', 'success']);
/** Live states another source may leave behind that the engine can take over from. */
const RESTING: ReadonlySet<AgentMood> = new Set(['idle', 'success']);

interface Track {
  agent: SimAgent;
  /** Busy by nature: loops forever. Otherwise it only plays the rounds it is woken for. */
  resident: boolean;
  /** Steps left in the current round, each with how long it lasts. */
  plan: { live: AgentLive | null; ms: number }[];
  /** What this engine last wrote, to tell its own state from someone else's. */
  written: AgentLive | undefined;
  /** Next working line for this agent. */
  cursor: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Someone else drove the agent since the engine last looked. */
  blocked: boolean;
}

export function createActivityEngine({
  agents,
  script,
  port,
  random,
  timing: overrides,
}: ActivityEngineOptions): ActivityEngine {
  const timing = { ...defaultTiming, ...overrides };
  const jitter = ([min, max]: readonly [number, number]) =>
    Math.round(min + random() * (max - min));
  const pick = (lines: string[]) => lines[Math.floor(random() * lines.length)] ?? null;

  const tracks = new Map<ID, Track>();
  for (const agent of agents) {
    if (!RESIDENT.has(agent.mood) && !VISITOR.has(agent.mood)) continue;
    tracks.set(agent.id, {
      agent,
      resident: RESIDENT.has(agent.mood),
      plan: [],
      written: undefined,
      cursor: Math.floor(random() * 3),
      timer: undefined,
      blocked: false,
    });
  }

  let hidden = false;
  let running = false;
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Free means nobody else is driving the agent right now: no live state, the engine's own, or a
   * resting one someone else left behind (the chat settles an agent to `success`, then idle).
   */
  const free = (track: Track) => {
    const current = port.get(track.agent.id);
    return current === undefined || current === track.written || RESTING.has(current.mood);
  };

  const write = (track: Track, live: AgentLive | null) => {
    if (live) port.set(track.agent.id, live);
    else port.clear(track.agent.id);
    track.written = live ?? undefined;
  };

  const later = (track: Track, ms: number, run: () => void) => {
    clearTimeout(track.timer);
    track.timer = undefined;
    if (hidden || !running) return;
    track.timer = setTimeout(() => {
      track.timer = undefined;
      run();
    }, ms);
  };

  const workLines = (track: Track) => {
    const own = script.work[track.agent.id];
    return own && own.length > 0 ? own : script.fallback;
  };

  /** One round: think, work through two or three things, reply, done, then rest. */
  const round = (track: Track): Track['plan'] => {
    const lines = workLines(track);
    const count = 2 + Math.floor(random() * 2);
    const plan: Track['plan'] = [
      {
        live: { mood: 'thinking', activity: pick(script.thinking) },
        ms: jitter(timing.step) * 0.6,
      },
    ];
    for (let i = 0; i < count; i++) {
      const activity = lines[track.cursor % lines.length] ?? null;
      track.cursor += 1;
      plan.push({ live: { mood: 'working', activity }, ms: jitter(timing.step) });
    }
    plan.push({
      live: { mood: 'speaking', activity: pick(script.replying) },
      ms: jitter(timing.speak),
    });
    plan.push({ live: { mood: 'success', activity: null }, ms: timing.success });
    // Back to rest. A visitor whose record says idle simply hands back to it.
    const rest =
      track.resident || track.agent.mood !== 'idle'
        ? { mood: 'idle' as const, activity: null }
        : null;
    plan.push({ live: rest, ms: track.resident ? jitter(timing.rest) : 0 });
    return plan.map((step) => ({ ...step, ms: Math.round(step.ms) }));
  };

  const advance = (track: Track) => {
    if (!free(track)) {
      // The chat (or anything else) is driving this agent: drop the round and look again later.
      track.plan = [];
      track.written = undefined;
      track.blocked = true;
      if (track.resident) later(track, timing.retry, () => advance(track));
      return;
    }
    if (track.blocked) {
      track.blocked = false;
      // The other source left the agent resting: let it rest before the next round, so a
      // finished reply is not followed at once by more work. Cleared entries resume right away.
      if (track.resident && port.get(track.agent.id) !== undefined) {
        track.plan = [];
        later(track, jitter(timing.rest), () => advance(track));
        return;
      }
    }
    if (track.plan.length === 0) {
      if (!track.resident) return;
      track.plan = round(track);
    }
    const step = track.plan.shift()!;
    write(track, step.live);
    if (track.plan.length === 0 && !track.resident) return;
    later(track, step.ms, () => advance(track));
  };

  const wake = () => {
    clearTimeout(wakeTimer);
    wakeTimer = undefined;
    if (hidden || !running) return;
    wakeTimer = setTimeout(() => {
      wakeTimer = undefined;
      if (random() < timing.wakeChance) {
        const sleepers = [...tracks.values()].filter(
          (track) => !track.resident && track.plan.length === 0 && !track.timer && free(track),
        );
        const chosen = sleepers[Math.floor(random() * sleepers.length)];
        if (chosen) {
          chosen.plan = round(chosen);
          advance(chosen);
        }
      }
      wake();
    }, jitter(timing.wake));
  };

  /** Picks every agent up: residents carry on their round, `success` settles, wake-ups resume. */
  const resume = () => {
    for (const track of tracks.values()) {
      if (track.plan.length > 0 || track.resident)
        later(track, jitter(timing.step) * 0.5, () => advance(track));
      else if (track.agent.mood === 'success' && track.written === undefined && free(track))
        later(track, timing.success, () => {
          if (free(track)) write(track, { mood: 'idle', activity: null });
        });
    }
    wake();
  };

  return {
    start: () => {
      if (running) return;
      running = true;
      resume();
    },
    stop: () => {
      running = false;
      clearTimeout(wakeTimer);
      for (const track of tracks.values()) {
        clearTimeout(track.timer);
        track.timer = undefined;
        if (track.written && port.get(track.agent.id) === track.written) port.clear(track.agent.id);
        track.written = undefined;
        track.plan = [];
      }
    },
    setHidden: (next) => {
      if (next === hidden) return;
      hidden = next;
      if (hidden) {
        clearTimeout(wakeTimer);
        wakeTimer = undefined;
        for (const track of tracks.values()) {
          clearTimeout(track.timer);
          track.timer = undefined;
        }
      } else if (running) resume();
    },
  };
}
