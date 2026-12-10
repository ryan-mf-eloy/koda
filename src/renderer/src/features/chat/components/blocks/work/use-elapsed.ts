import { useEffect, useState } from 'react';

/** Seconds counting up from `start` once per second while `running`. */
export function useElapsed(start: number, running: boolean): number {
  const [extra, setExtra] = useState(0);
  useEffect(() => {
    if (!running) return;
    const began = Date.now();
    const id = window.setInterval(() => setExtra(Math.floor((Date.now() - began) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [running]);
  return start + (running ? extra : 0);
}
