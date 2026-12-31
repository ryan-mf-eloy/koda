import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBarPace } from './use-bar-pace';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('L27 B21: patches and the clock together change the bar at most once in a second', () => {
  let drawn = 0;
  const { result, unmount } = renderHook(() => {
    drawn += 1;
    return useBarPace<number>();
  });
  const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  const patch = () => act(() => result.current.update((before = 0) => before + 1));
  const start = Date.now();

  // The first one is there at once: the bar has nothing before it.
  drawn = 0;
  patch();
  expect(result.current.value).toBe(1);
  expect(drawn).toBe(1);

  for (let n = 0; n < 40; n++) {
    pass(250);
    patch();
  }
  expect(drawn).toBeLessThanOrEqual(11);
  pass(1_000);
  expect(result.current.value).toBe(41);

  // Nothing comes: only the clock goes on, and it needs no second hand.
  drawn = 0;
  for (let n = 0; n < 60; n++) pass(1_000);
  expect(drawn).toBe(12);
  expect(result.current.now - start).toBeGreaterThan(65_000);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
