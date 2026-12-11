import { RPCHandler } from '@orpc/server/message-port';
import type { SupportedMessagePort } from '@orpc/client/message-port';
import type { Core } from './compose';
import type { RpcContext } from './context';
import { createCallInterceptor } from './interceptor';

export type { SupportedMessagePort };

type ClosablePort = SupportedMessagePort & {
  on?: (event: 'close', listener: () => void) => void;
  addEventListener?: (event: 'close', listener: () => void) => void;
};

/**
 * Serves the router over MessagePorts (desktop clients, L01 §3.1). One handler per Core; each
 * attached port gets its own context. A port that closes ends all its streams (L01 §5.7); the
 * host calls `detach` when main reports `detachClient`.
 */
export function createPortServer(
  core: Pick<Core, 'router' | 'ports' | 'guards' | 'lifecycle' | 'streams'>,
) {
  const handler = new RPCHandler<RpcContext>(core.router, {
    clientInterceptors: [
      createCallInterceptor({ ...core.ports, guards: core.guards, lifecycle: core.lifecycle }),
    ],
  });
  return {
    attach(port: SupportedMessagePort, context: RpcContext): void {
      handler.upgrade(port, { context });
      const closable = port as ClosablePort;
      const closed = (): void => core.streams.closeClient(context.clientId);
      if (typeof closable.on === 'function') closable.on('close', closed);
      else closable.addEventListener?.('close', closed);
      const startable = port as { start?: () => void };
      startable.start?.();
    },
    detach(clientId: string): void {
      core.streams.closeClient(clientId);
    },
  };
}
