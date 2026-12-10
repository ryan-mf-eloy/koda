import { useEffect, useMemo, useState } from 'react';
import type { Provider, StatusSnapshot } from '@/domain';
import { liveUpdatesEnabled } from '@/shared/live';
import { useReducedMotion } from '@/shared/preferences';
import { applyLive, initialLive, tick, windowKey } from '../lib/live';

const INTERVAL_SECONDS = 4;

export interface LiveStatus {
  providers: Provider[];
  todayTokens: number;
  todayCostUsd: number;
}

/**
 * Keeps the bar feeling alive: every few seconds today's tokens and cost tick up, reset timers
 * count down and one usage window creeps. Paused under reduced motion and `?live=off`.
 */
export function useLiveStatus(providers: Provider[], status?: StatusSnapshot): LiveStatus {
  const reduced = useReducedMotion();
  const [live, setLive] = useState(initialLive);
  const keys = useMemo(
    () => providers.flatMap((p) => p.usage.map((w) => windowKey(p.id, w.id))),
    [providers],
  );
  const active =
    liveUpdatesEnabled() && !reduced && status !== undefined && (status.runningAgents ?? 0) > 0;

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setLive((state) => tick(state, INTERVAL_SECONDS, keys, Math.random));
    }, INTERVAL_SECONDS * 1000);
    return () => window.clearInterval(id);
  }, [active, keys]);

  const liveProviders = useMemo(() => applyLive(providers, live), [providers, live]);

  return {
    providers: liveProviders,
    todayTokens: (status?.todayTokens ?? 0) + live.tokens,
    todayCostUsd: (status?.todayCostUsd ?? 0) + live.costUsd,
  };
}
