import { act, renderHook } from '@testing-library/react';
import { usePlayback } from './use-playback';

describe('usePlayback', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('advances while playing and stops at the end', () => {
    const { result } = renderHook(() => usePlayback(2));
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(true);
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.position).toBeCloseTo(1, 5);
    act(() => vi.advanceTimersByTime(5000));
    expect(result.current.position).toBe(2);
    expect(result.current.ended).toBe(true);
    expect(result.current.playing).toBe(false);
  });

  it('replays from the start once ended and clamps seeks', () => {
    const { result } = renderHook(() => usePlayback(3));
    act(() => result.current.seek(99));
    expect(result.current.ended).toBe(true);
    act(() => result.current.toggle());
    expect(result.current.position).toBe(0);
    expect(result.current.playing).toBe(true);
    act(() => result.current.seek(-4));
    expect(result.current.position).toBe(0);
  });
});
