import { blinkTiming, hashSeed, randomMascot } from './seed';
import { mascotShapes } from './shapes';

describe('randomMascot', () => {
  it('is deterministic for a seed', () => {
    expect(randomMascot('x')).toEqual(randomMascot('x'));
    expect(hashSeed('nova')).toBe(hashSeed('nova'));
  });

  it('differs across seeds', () => {
    const specs = ['a', 'b', 'c', 'd', 'e', 'f'].map((seed) => JSON.stringify(randomMascot(seed)));
    expect(new Set(specs).size).toBeGreaterThan(3);
  });

  it('produces valid specs', () => {
    for (let i = 0; i < 50; i++) {
      const spec = randomMascot(`seed-${i}`);
      expect(spec.seed).toBe(`seed-${i}`);
      expect(mascotShapes).toContain(spec.shape);
      expect(spec.hue).toBeGreaterThanOrEqual(0);
      expect(spec.hue).toBeLessThan(360);
      expect(['round', 'oval', 'dot', 'wide']).toContain(spec.eyes);
    }
  });

  it('derives a stable 3–6s blink with a negative phase', () => {
    const timing = blinkTiming('rune');
    expect(timing).toEqual(blinkTiming('rune'));
    expect(timing.duration).toBeGreaterThanOrEqual(3);
    expect(timing.duration).toBeLessThanOrEqual(6);
    expect(timing.delay).toBeLessThanOrEqual(0);
    expect(blinkTiming('rune')).not.toEqual(blinkTiming('nova'));
  });
});
