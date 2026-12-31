import { useCallback, useEffect, useRef, useState } from 'react';
import { clockNow, everyWhileVisible, liveUpdatesEnabled } from '@/shared/live';

/** The bar changes at most this often (L27 B21). */
const PACE_MS = 1_000;
/** The bar prints minutes, so its clock needs no seconds. */
const CLOCK_MS = 5_000;

/**
 * A value and the time that are drawn together. The Core sends up to four patches a second and the
 * clock goes on beside them: what comes within a second of the last change waits, and is one change.
 */
export function useBarPace<T>(): {
  value: T | undefined;
  now: number;
  update: (change: (before: T | undefined) => T | undefined) => void;
} {
  const [shown, setShown] = useState<{ value: T | undefined; now: number }>(() => ({
    value: undefined,
    now: clockNow(),
  }));
  const newest = useRef<T | undefined>(undefined);
  const shownAt = useRef(Number.NEGATIVE_INFINITY);
  const timer = useRef<number | undefined>(undefined);

  const update = useCallback((change: (before: T | undefined) => T | undefined) => {
    newest.current = change(newest.current);
    if (timer.current !== undefined) return;
    const show = () => {
      timer.current = undefined;
      shownAt.current = Date.now();
      setShown({ value: newest.current, now: clockNow() });
    };
    const wait = shownAt.current + PACE_MS - Date.now();
    // A clock that somebody set back makes nobody wait longer than usual.
    if (wait > 0) timer.current = window.setTimeout(show, Math.min(wait, PACE_MS));
    else show();
  }, []);

  useEffect(() => {
    if (!liveUpdatesEnabled()) return;
    return everyWhileVisible(CLOCK_MS, () => update((value) => value));
  }, [update]);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    },
    [],
  );
  return { ...shown, update };
}
