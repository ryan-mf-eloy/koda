import { useEffect, useState } from 'react';
import { clockNow, liveUpdatesEnabled } from './clock';

/**
 * The current time in ms, refreshed every `intervalMs` so relative times stay fresh.
 * Under `?live=off` it never ticks (and starts from the frozen app-start time).
 */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(clockNow);
  useEffect(() => {
    if (!liveUpdatesEnabled()) return;
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
