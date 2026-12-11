import { RPCHandler } from '@orpc/server/message-port';
import type { SupportedMessagePort } from '@orpc/client/message-port';
import type { Core } from './compose';
import type { RpcContext } from './context';
import { createCallInterceptor } from './interceptor';

export type { SupportedMessagePort };

/**
 * Serves the router over MessagePorts (desktop clients, L01 §3.1). One handler per Core; each
 * attached port gets its own context. Closing a port cancels its streams.
 */
export function createPortServer(core: Pick<Core, 'router' | 'ports' | 'guards'>) {
  const handler = new RPCHandler<RpcContext>(core.router, {
    clientInterceptors: [createCallInterceptor({ ...core.ports, guards: core.guards })],
  });
  return {
    attach(port: SupportedMessagePort, context: RpcContext): void {
      handler.upgrade(port, { context });
      const startable = port as { start?: () => void };
      startable.start?.();
    },
  };
}
