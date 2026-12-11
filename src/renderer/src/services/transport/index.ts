import type { KodaClient } from '@koda/contracts/rpc';
import { createCoreConnection, type CoreConnection } from './core-client';

export { createCoreConnection, type CoreConnection } from './core-client';
export { listenForCorePorts, type CorePort } from './port-listener';

let connection: CoreConnection | undefined;

/**
 * The typed Core client when running in Electron (the preload exposes `window.koda`), created
 * once per page load; `undefined` in the browser build, where `services` stays on mock data.
 */
export function coreClient(): KodaClient | undefined {
  if (typeof window === 'undefined' || !window.koda) return undefined;
  const bridge = window.koda;
  connection ??= createCoreConnection(window, () => bridge.requestPort());
  return connection.client;
}
