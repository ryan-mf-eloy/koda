import { RPCHandler } from '@orpc/server/ws';
import type { WebSocket } from 'ws';
import type { ClientInfo, Core } from './compose';
import type { RpcContext } from './context';
import { createCallInterceptor } from './interceptor';

/**
 * Serves the router over `ws` sockets (dev attach, L01 §5.13; remote clients arrive with L24).
 * The caller authenticates the socket first; `attach` then hands every later message to oRPC. A
 * socket that closes ends all its streams (L01 §5.7). Attach and close are stored as
 * `client.connected` / `client.disconnected` with the channel `kind` (§3.5).
 */
export function createWsServer(
  core: Pick<Core, 'router' | 'ports' | 'guards' | 'lifecycle' | 'streams' | 'recordClient'>,
  kind: Extract<ClientInfo['kind'], 'dev-attach' | 'remote' | 'host-link'> = 'dev-attach',
) {
  const handler = new RPCHandler<RpcContext>(core.router, {
    clientInterceptors: [
      createCallInterceptor({ ...core.ports, guards: core.guards, lifecycle: core.lifecycle }),
    ],
  });
  return {
    attach(ws: WebSocket, context: RpcContext): void {
      void handler.upgrade(ws, { context });
      const client: ClientInfo = { clientId: context.clientId, principal: context.principal, kind };
      core.recordClient('connected', client);
      ws.once('close', () => {
        core.streams.closeClient(context.clientId);
        core.recordClient('disconnected', client);
      });
    },
  };
}
