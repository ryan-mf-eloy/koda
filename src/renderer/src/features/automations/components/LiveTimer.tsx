import { useEffect, useState } from 'react';
import { formatDuration } from '@/shared/lib/format';

export interface LiveTimerProps {
  since: string;
  className?: string;
}

/** Elapsed time that ticks every second while a run is in progress. */
export function LiveTimer({ since, className }: LiveTimerProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.max(0, (now - new Date(since).getTime()) / 1000);
  return <span className={className}>{formatDuration(seconds)}</span>;
}
