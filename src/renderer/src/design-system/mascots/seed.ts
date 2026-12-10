import type { MascotEyes, MascotSpec } from '@/domain';
import { hues } from '@/design-system/tokens';
import { mascotShapes } from './shapes';

/** 32-bit FNV-1a hash of a string. */
export function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic PRNG (mulberry32) returning floats in [0, 1). */
export function seededRandom(seed: string): () => number {
  let state = hashSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mascotEyes: readonly MascotEyes[] = ['round', 'oval', 'dot', 'wide'];

const pick = <T>(list: readonly T[], random: () => number): T =>
  list[Math.floor(random() * list.length)]!;

/** A full mascot spec from any string. Same seed → same character. */
export function randomMascot(seed: string): MascotSpec {
  const random = seededRandom(seed);
  const base = pick(Object.values(hues), random);
  // Jitter around a named hue so characters feel related but not identical.
  const hue = Math.round((base + (random() - 0.5) * 16 + 360) % 360);
  return { seed, shape: pick(mascotShapes, random), hue, eyes: pick(mascotEyes, random) };
}

/** Blink rhythm for a seed: a 3–6s period and a phase so rows never blink in unison. */
export function blinkTiming(seed: string): { duration: number; delay: number } {
  const random = seededRandom(`${seed}:blink`);
  const duration = 3 + random() * 3;
  return {
    duration: Math.round(duration * 100) / 100,
    delay: -Math.round(random() * duration * 100) / 100,
  };
}
