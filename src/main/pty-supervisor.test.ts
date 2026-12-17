import { it, expect, vi } from 'vitest';
import { realMainClock } from './crash-history';
import { supervisePty } from './pty-supervisor';
vi.mock('electron', () => ({}));
it('L20 AC 17: backs off across PTY host generations and cancels a pending restart on Core exit', () => {
  vi.useFakeTimers();
  try {
    const run = vi.fn((_epoch: number, _fail: () => void) => vi.fn());
    const stop = supervisePty(realMainClock, run);
    run.mock.calls[0]?.[1]();
    vi.advanceTimersByTime(499);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(run.mock.calls[1]?.[0]).toBe(2);
    run.mock.calls[1]?.[1]();
    vi.advanceTimersByTime(999);
    stop();
    vi.advanceTimersByTime(60000);
    expect(run).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
