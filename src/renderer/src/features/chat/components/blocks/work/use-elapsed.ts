import { useEffect, useState } from 'react';
import { liveUpdatesEnabled } from '@/shared/live';

/** Seconds counting up from `start` once per second while `running` (frozen under `?live=off`). */
export function useElapsed(start: number, running: boolean): number {
  const [extra, setExtra] = useState(0);
  useEffect(() => {
    if (!running || !liveUpdatesEnabled()) return;
    const began = Date.now();
    const id = window.setInterval(() => setExtra(Math.floor((Date.now() - began) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [running]);
  return start + (running ? extra : 0);
}
