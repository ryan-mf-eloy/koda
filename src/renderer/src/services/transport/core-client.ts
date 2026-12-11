import { createORPCClient, DynamicLink } from '@orpc/client';
import { RPCLink } from '@orpc/client/message-port';
import type { KodaClient } from '@koda/contracts/rpc';
import { listenForCorePorts, type CorePort } from './port-listener';

type Link = RPCLink<Record<never, never>>;

export interface CoreConnection {
  client: KodaClient;
  /** The epoch of the Core the current port talks to, or `undefined` while disconnected. */
  coreEpoch(): number | undefined;
  dispose(): void;
}

/**
 * The desktop `ipc` transport (L30 §5.1). Calls go through a `DynamicLink` that waits for a port
 * when there is none, because a call on a closed port never settles (spike S2). When the port
 * closes (renderer reload, Core restart) the link is dropped and the next port replaces it.
 */
export function createCoreConnection(target: Window, requestPort: () => void): CoreConnection {
  let current: { link: Link; epoch: number } | undefined;
  let waiting: ((link: Link) => void)[] = [];

  const accept = ({ port, coreEpoch }: CorePort) => {
    const link: Link = new RPCLink({ port });
    port.addEventListener('close', () => {
      if (current?.link === link) current = undefined;
    });
    port.start();
    current = { link, epoch: coreEpoch };
    const resolvers = waiting;
    waiting = [];
    for (const resolve of resolvers) resolve(link);
  };

  const stop = listenForCorePorts(target, accept);
  const client: KodaClient = createORPCClient(
    new DynamicLink(() =>
      current ? current.link : new Promise<Link>((resolve) => waiting.push(resolve)),
    ),
  );
  requestPort();

  return {
    client,
    coreEpoch: () => current?.epoch,
    dispose: stop,
  };
}
