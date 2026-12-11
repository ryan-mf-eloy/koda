import { KodaError } from '../kernel';
import type { HostBridge, RpcGuards } from './ports';

/** The bridge of a Core without a host (headless, or until P1 wires main): `core.no_host`. */
export const noHostBridge: HostBridge = {
  call(method) {
    return Promise.reject(new KodaError('core.no_host', { detail: method }));
  },
};

/**
 * M1 guards until their packages land. No paired devices or host links exist in M1, so no remote
 * principal holds a scope (fail closed); the other guards let every call through unchanged.
 */
export const DEFAULT_GUARDS: RpcGuards = {
  scopes: { scopesOf: () => [] },
  accessLoader: { load: () => Promise.resolve(undefined) },
  idempotency: { lookup: () => Promise.resolve(undefined) },
  streams: { open: () => () => undefined },
  disk: { state: () => 'ok' },
  rateLimit: { take: () => null },
};

export function withDefaultGuards(guards: Partial<RpcGuards> = {}): RpcGuards {
  return { ...DEFAULT_GUARDS, ...guards };
}
