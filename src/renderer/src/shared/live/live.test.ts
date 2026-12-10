import { act, renderHook } from '@testing-library/react';
import { appStartedAt, clockNow, liveUpdatesEnabled, useNow } from '.';

function setSearch(search: string) {
  window.history.replaceState(null, '', `/${search}`);
}

describe('@/shared/live', () => {
  afterEach(() => {
    setSearch('');
    vi.useRealTimers();
  });

  it('is live unless ?live=off', () => {
    expect(liveUpdatesEnabled()).toBe(true);
    setSearch('?live=off');
    expect(liveUpdatesEnabled()).toBe(false);
  });

  it('freezes the clock at app start under ?live=off', () => {
    setSearch('?live=off');
    expect(clockNow()).toBe(appStartedAt());
  });

  it('ticks useNow only while live', () => {
    vi.useFakeTimers();
    setSearch('?live=off');
    const frozen = renderHook(() => useNow(1000));
    act(() => vi.advanceTimersByTime(5000));
    expect(frozen.result.current).toBe(appStartedAt());

    setSearch('');
    const live = renderHook(() => useNow(1000));
    const before = live.result.current;
    act(() => vi.advanceTimersByTime(5000));
    expect(live.result.current).toBeGreaterThan(before);
  });
});
