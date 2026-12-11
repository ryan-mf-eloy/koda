import { KodaError } from '@koda/contracts/errors';
import { mockServices } from '../mock';
import type { KodaTarget } from '../target';
import type { KodaServices } from '../types';

/** `common.coming_soon` marker: the detail every unavailable legacy method rejects with. */
export const LEGACY_UNAVAILABLE = 'legacy-unavailable';

/** True for the rejection of a legacy method that has no Core procedure yet. */
export function isLegacyUnavailable(error: unknown): boolean {
  return error instanceof KodaError && error.detail === LEGACY_UNAVAILABLE;
}

function unavailableServices(): KodaServices {
  const reject = () =>
    Promise.reject(new KodaError('rpc.not_found', { detail: LEGACY_UNAVAILABLE }));
  const group = (methods: object) =>
    Object.fromEntries(Object.keys(methods).map((name) => [name, reject]));
  return Object.fromEntries(
    Object.entries(mockServices).map(([name, methods]) => [name, group(methods as object)]),
  ) as unknown as KodaServices;
}

/**
 * The legacy `KodaServices` per target (L30 §5.3): the web build keeps the fixtures until each
 * feature moves to `useQuery`; the desktop and the PWA serve no fixture, so every legacy method
 * rejects `rpc.not_found` (detail `legacy-unavailable`) and screens show "Coming soon". The app
 * still exports `mockServices` as `services` until R2 migrates the stores (M1 plan §3).
 */
export function legacyServices(target: KodaTarget): KodaServices {
  return target === 'web' ? mockServices : unavailableServices();
}
