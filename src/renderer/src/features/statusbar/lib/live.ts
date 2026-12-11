import type { Provider } from '@/domain';

/** Blended price used to turn nudged tokens into cost, USD per token (~$8 per million). */
const PRICE_PER_TOKEN = 8 / 1_000_000;

/** What has happened since the snapshot was loaded: time passed, tokens spent, usage crept up. */
export interface LiveState {
  elapsedSeconds: number;
  tokens: number;
  costUsd: number;
  /** Extra usage ratio per `providerId/windowId`. */
  bumps: Record<string, number>;
}

export const initialLive: LiveState = { elapsedSeconds: 0, tokens: 0, costUsd: 0, bumps: {} };

export const windowKey = (providerId: string, windowId: string) => `${providerId}/${windowId}`;

/**
 * One heartbeat of a busy workspace: `seconds` pass, a few thousand tokens are spent and one
 * random usage window creeps up by up to 0.4 points. `random` returns 0–1.
 */
export function tick(
  state: LiveState,
  seconds: number,
  windowKeys: string[],
  random: () => number,
): LiveState {
  const tokens = Math.round(1_500 + random() * 9_000);
  const key = windowKeys[Math.floor(random() * windowKeys.length)];
  const bump = 0.0005 + random() * 0.0035;
  return {
    elapsedSeconds: state.elapsedSeconds + seconds,
    tokens: state.tokens + tokens,
    costUsd: state.costUsd + tokens * PRICE_PER_TOKEN,
    bumps: key ? { ...state.bumps, [key]: (state.bumps[key] ?? 0) + bump } : state.bumps,
  };
}

/** Providers with reset timers counted down and usage bumps applied. */
export function applyLive(providers: Provider[], live: LiveState): Provider[] {
  if (live === initialLive) return providers;
  return providers.map((provider) =>
    provider.usage.length === 0
      ? provider
      : {
          ...provider,
          usage: provider.usage.map((window) => {
            if (window.used === null || window.resetsInSeconds === null) return window;
            const left = window.resetsInSeconds - live.elapsedSeconds;
            if (left <= 0) return { ...window, used: 0, resetsInSeconds: 0 };
            const used = window.used + (live.bumps[windowKey(provider.id, window.id)] ?? 0);
            return { ...window, used: Math.min(1, used), resetsInSeconds: left };
          }),
        },
  );
}
