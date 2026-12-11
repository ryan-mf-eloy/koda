/** The Core's API: composition root, router and the transports' servers. */
export { openCore, type Core, type CoreOverrides, type CorePorts } from './compose';
export { createInProcessClient } from './client';
export { createPortServer, type SupportedMessagePort } from './message-port';
export { createRouter, type KodaRouter, type ModuleFacades, type RouterDeps } from './router';
export { DEFAULT_GUARDS, noHostBridge } from './port-defaults';
export type * from './ports';
export type { RpcContext } from './context';
