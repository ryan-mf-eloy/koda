/**
 * The build target (L30 §5.1): `desktop` (electron-vite renderer), `web` (`vite.web.config.ts`)
 * or `pwa` (M10). Fixed at build time by the Vite `define` `__KODA_TARGET__`; never detected at
 * run time once the define exists.
 *
 * Until the coordinator adds the define (vite.shared.ts / electron.vite.config.ts) and its
 * `env.d.ts` declaration, `__KODA_TARGET__` is undefined and the target falls back to the presence
 * of the preload bridge (`window.koda`), which is what the M0 code did. The fallback goes away
 * with the define; the bundle check (L30 §10 #1) only passes once it is in place.
 */
export type KodaTarget = 'desktop' | 'web' | 'pwa';

// Module-local declaration: the global one comes with the coordinator's env.d.ts.
declare const __KODA_TARGET__: KodaTarget | undefined;

function fallbackTarget(): KodaTarget {
  return typeof window !== 'undefined' && window.koda !== undefined ? 'desktop' : 'web';
}

export const KODA_TARGET: KodaTarget =
  typeof __KODA_TARGET__ === 'undefined' ? fallbackTarget() : __KODA_TARGET__;

/** Startup parameters of the page URL (`?core=attach&seed=empty#/agents`), read once at boot. */
export function readStartupParams(search: string): URLSearchParams {
  return new URLSearchParams(search);
}

export function pageSearch(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}
