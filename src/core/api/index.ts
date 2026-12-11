/** The Core's API: composition root, router and the transports' servers. */
export { openCore, type Core, type CorePorts } from './compose';
export { createInProcessClient } from './client';
export { createPortServer, type SupportedMessagePort } from './message-port';
export { createRouter, type KodaRouter, type RouterDeps } from './router';
export type { RpcContext } from './context';
