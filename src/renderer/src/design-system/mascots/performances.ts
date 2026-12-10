import type { AgentMood } from '@/domain';
import {
  expressions,
  shiftEyes,
  squashEyes,
  type EyePair,
  type ExpressionName,
} from './expressions';

/** Every state a mascot can act out: the agent moods plus `connecting`, used by loaders. */
export type MascotMood = AgentMood | 'connecting';

export const mascotMoods: readonly MascotMood[] = [
  'idle',
  'thinking',
  'working',
  'speaking',
  'success',
  'error',
  'waiting',
  'sleeping',
  'connecting',
];

/** How eyes travel to a pose. `blink` is a fast, stiff close; `soft` a slow drift. */
export type EyeSpring = 'snappy' | 'soft' | 'blink';

/** One beat of an eye performance: a pose and how long to hold it. */
export interface EyeStep {
  eyes: EyePair;
  hold: number;
  spring?: EyeSpring;
}

export interface Performance {
  /** Pose shown for still drawings and reduced motion. */
  rest: ExpressionName;
  /** Whether the eyes follow the pointer on top of the performance. */
  gaze: boolean;
  /** The next few beats. Called again when they run out, so loops never repeat exactly. */
  next: (random: () => number) => EyeStep[];
}

const between = (random: () => number, min: number, max: number) => min + random() * (max - min);

const pose = (name: ExpressionName) => expressions[name];

/** A blink that squashes on the way down and settles back to `eyes`. */
const blink = (eyes: EyePair, random: () => number, hold = 0): EyeStep[] => [
  { eyes: pose('blink'), hold: 70, spring: 'blink' },
  { eyes, hold: hold || between(random, 1600, 3800), spring: 'snappy' },
];

const doubleBlink = (eyes: EyePair, random: () => number): EyeStep[] => [
  { eyes: pose('blink'), hold: 60, spring: 'blink' },
  { eyes, hold: 110, spring: 'snappy' },
  ...blink(eyes, random),
];

export const performances: Record<MascotMood, Performance> = {
  idle: {
    rest: 'neutral',
    gaze: true,
    next: (random) => {
      const roll = random();
      const base = pose('neutral');
      if (roll < 0.5) return blink(base, random);
      if (roll < 0.7) {
        const side = random() < 0.5 ? 'lookLeft' : 'lookRight';
        return [{ eyes: pose(side), hold: between(random, 600, 1300) }, ...blink(base, random)];
      }
      if (roll < 0.84) {
        // Small saccades: tiny hops around the centre.
        return [
          { eyes: shiftEyes(base, between(random, -2, 2), between(random, -1.2, 1)), hold: 380 },
          { eyes: shiftEyes(base, between(random, -2, 2), between(random, -1, 1)), hold: 420 },
          { eyes: base, hold: between(random, 1200, 2400) },
        ];
      }
      if (roll < 0.93) return doubleBlink(base, random);
      const playful = random() < 0.5 ? 'grimace' : 'quizzical';
      return [{ eyes: pose(playful), hold: 700 }, ...blink(base, random)];
    },
  },
  thinking: {
    rest: 'lookUp',
    gaze: false,
    next: (random) => {
      const up = pose('lookUp');
      const steps: EyeStep[] = [
        { eyes: shiftEyes(up, -3.4, 0), hold: between(random, 700, 1100), spring: 'soft' },
        { eyes: shiftEyes(up, 3.4, -0.4), hold: between(random, 700, 1100), spring: 'soft' },
      ];
      if (random() < 0.35) steps.push(...blink(up, random, 500));
      if (random() < 0.2) steps.push({ eyes: pose('quizzical'), hold: 600 });
      return steps;
    },
  },
  working: {
    rest: 'reading',
    gaze: false,
    next: (random) => {
      const read = pose('reading');
      // A line of reading: three quick hops right, then a sweep back.
      const steps: EyeStep[] = [-3, -1, 1, 3].map((dx) => ({
        eyes: shiftEyes(read, dx, 0),
        hold: between(random, 170, 260),
      }));
      steps.push({ eyes: shiftEyes(read, -3, 0.6), hold: 200 });
      if (random() < 0.18) steps.push(...blink(shiftEyes(read, -3, 0.6), random, 200));
      if (random() < 0.12) steps.push({ eyes: pose('focused'), hold: 700 });
      return steps;
    },
  },
  speaking: {
    rest: 'neutral',
    gaze: true,
    next: (random) => {
      const base = pose('neutral');
      const steps: EyeStep[] = Array.from({ length: 4 }, () => ({
        eyes: squashEyes(base, between(random, 0.78, 0.9), 1.06),
        hold: between(random, 120, 180),
      })).flatMap((step) => [step, { eyes: base, hold: between(random, 140, 220) }]);
      if (random() < 0.25) steps.push(...blink(base, random, 300));
      if (random() < 0.15) steps.push({ eyes: pose('happy'), hold: 500 });
      return steps;
    },
  },
  success: {
    rest: 'happy',
    gaze: false,
    next: (random) => [
      { eyes: pose('happy'), hold: between(random, 2400, 4000) },
      { eyes: pose('excited'), hold: 520 },
      { eyes: pose('happy'), hold: 400 },
    ],
  },
  error: {
    rest: 'sad',
    gaze: false,
    next: (random) => [
      { eyes: pose('dizzy'), hold: 900 },
      { eyes: shiftEyes(pose('dizzy'), 0.8, 0.4), hold: 300 },
      { eyes: pose('sad'), hold: between(random, 2600, 4200), spring: 'soft' },
      { eyes: pose('blink'), hold: 140, spring: 'blink' },
      { eyes: pose('sad'), hold: between(random, 1800, 3000), spring: 'soft' },
    ],
  },
  waiting: {
    rest: 'wide',
    gaze: false,
    next: (random) => [
      { eyes: pose('wide'), hold: between(random, 1800, 2800) },
      ...doubleBlink(pose('wide'), random),
    ],
  },
  sleeping: {
    rest: 'sleepy',
    gaze: false,
    next: () => [
      { eyes: squashEyes(pose('sleepy'), 0.75, 0.96), hold: 2200, spring: 'soft' },
      { eyes: pose('sleepy'), hold: 2400, spring: 'soft' },
    ],
  },
  connecting: {
    rest: 'neutral',
    gaze: false,
    next: () => {
      const base = pose('neutral');
      const tall = { width: 6.8, height: 12.6 };
      const small = { height: 4.2, y: 1.6 };
      const big = (i: 0 | 1): EyePair =>
        i === 0
          ? [
              { ...base[0], ...tall },
              { ...base[1], ...small },
            ]
          : [
              { ...base[0], ...small },
              { ...base[1], ...tall },
            ];
      return [
        { eyes: big(0), hold: 360 },
        { eyes: big(1), hold: 360 },
      ];
    },
  },
};
