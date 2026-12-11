import type { KodaClient } from '@koda/contracts/rpc';
import type { KodaTarget } from '../target';
import { createIpcTransport } from './core-client';
import { selectTransport } from './select';
import type { Transport } from './types';
import { browserWsOptions, createWsTransport } from './ws-client';

export { createIpcTransport, type IpcTransportOptions, type PortLinkFactory } from './core-client';
export { CALL_TIMEOUT_MS, GuardedLink } from './guarded-link';
export { listenForCorePorts, type CorePort } from './port-listener';
export { selectTransport } from './select';
export {
  Emitter,
  realTimers,
  type LinkEvent,
  type Timers,
  type Transport,
  type TransportKind,
} from './types';
export {
  WS_BACKOFF_MS,
  backoffDelay,
  createWsTransport,
  devAttachAuthMessage,
  type AttachInfo,
  type WsTransportOptions,
} from './ws-client';

// Module-local declaration: the global one comes with the coordinator's env.d.ts.
declare const __KODA_TARGET__: KodaTarget | undefined;

/**
 * Creates this window's transport (L30 §5.1). The mock Core is reached only through the dynamic
 * import below, guarded by the build-time target, so the desktop and PWA bundles drop it (rule 1,
 * sentinel check). Without the define (before the coordinator adds it) the guard falls back to
 * "no preload bridge", the M0 behaviour.
 */
export async function createTransport(
  target: KodaTarget,
  params: URLSearchParams,
): Promise<Transport> {
  const kind = selectTransport(target, params);
  if (kind === 'ipc') {
    return createIpcTransport({
      target: window,
      requestPort: () => window.koda?.requestPort(),
    });
  }
  if (kind === 'ws') return createWsTransport(browserWsOptions());
  // `typeof` first: without the define, reading `__KODA_TARGET__` throws a ReferenceError.
  const built = typeof __KODA_TARGET__ === 'undefined' ? undefined : __KODA_TARGET__;
  if (built === 'web' || (built === undefined && typeof window !== 'undefined' && !window.koda)) {
    const { createMockTransport } = await import('../mock-core');
    return createMockTransport({ params });
  }
  throw new Error(`transport ${kind} is not available on target ${target}`);
}

let legacyIpc: Transport | undefined;
let sharedTransport: (() => Transport | undefined) | undefined;

/** The data layer registers its transport so `coreClient` reuses it instead of a second port. */
export function shareTransport(get: () => Transport | undefined): void {
  sharedTransport = get;
}

/**
 * The typed Core client when running in Electron; `undefined` in the browser build. Reuses the
 * data layer's `ipc` transport once it exists, else opens one per page load. Kept for
 * `useCoreInfo` (M0 walking skeleton) until About moves to `useQuery`.
 */
export function coreClient(): KodaClient | undefined {
  if (typeof window === 'undefined' || !window.koda) return undefined;
  const shared = sharedTransport?.();
  if (shared?.kind === 'ipc') return shared.client;
  const bridge = window.koda;
  legacyIpc ??= createIpcTransport({ target: window, requestPort: () => bridge.requestPort() });
  return legacyIpc.client;
}
