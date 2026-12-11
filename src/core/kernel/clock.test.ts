import { describe, expect, it } from 'vitest';
import { FakeClock, toIso } from './clock';

describe('FakeClock', () => {
  it('only moves when advanced and fires due timers in order', () => {
    const clock = new FakeClock(1_000);
    const fired: string[] = [];
    clock.setTimer(200, () => fired.push('b'));
    clock.setTimer(100, () => {
      fired.push('a');
      clock.setTimer(50, () => fired.push('a2'));
    });
    const cancel = clock.setTimer(150, () => fired.push('cancelled'));
    cancel();
    expect(clock.now()).toBe(1_000);
    clock.advance(99);
    expect(fired).toEqual([]);
    clock.advance(101);
    expect(fired).toEqual(['a', 'a2', 'b']);
    expect(clock.now()).toBe(1_200);
    expect(clock.pendingTimers()).toBe(0);
  });

  it('formats ISO-8601', () => {
    expect(toIso(Date.UTC(2026, 11, 11, 10, 0, 0))).toBe('2026-12-11T10:00:00.000Z');
  });
});
