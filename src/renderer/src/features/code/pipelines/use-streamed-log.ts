import { useEffect, useState } from 'react';

/**
 * For a running job, reveals the log a line at a time (starting about halfway) to look live.
 * Finished jobs show the whole log at once.
 */
export function useStreamedLog(log: string | undefined, running: boolean): string[] {
  const lines = log ? log.split('\n') : [];
  const start = running ? Math.ceil(lines.length / 2) : lines.length;
  const [state, setState] = useState({ log, shown: start });
  const shown = state.log === log ? state.shown : start;

  useEffect(() => {
    if (!running) return;
    const total = log ? log.split('\n').length : 0;
    const timer = setInterval(() => {
      setState((current) => {
        const base = current.log === log ? current.shown : Math.ceil(total / 2);
        return { log, shown: Math.min(total, base + 1) };
      });
    }, 900);
    return () => clearInterval(timer);
  }, [log, running]);

  return lines.slice(0, Math.max(shown, 0));
}
