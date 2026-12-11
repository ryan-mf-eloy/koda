import { implement } from '@orpc/server';
import { contract, type Hello, type SystemInfo } from '@koda/contracts/rpc';
import type { Principal } from '@koda/contracts/principal';
import { toIso, type Clock, type EventBus, type KernelEvents } from '../kernel';
import type { ChangeFeed } from '../db';
import type { RpcContext } from './context';
import { watchChanges } from './feed-stream';

/** What the router needs from the composed Core. */
export interface RouterDeps {
  clock: Clock;
  bus: EventBus<KernelEvents>;
  feed: ChangeFeed;
  info(): SystemInfo;
  hello(principal: Principal): Hello;
}

/** Implements the contract. Handlers stay thin: they call module services. */
export function createRouter(deps: RouterDeps) {
  const os = implement(contract).$context<RpcContext>();
  return os.router({
    system: {
      ping: os.system.ping.handler(({ input }) => ({
        ok: true as const,
        ...(input.nonce === undefined ? {} : { nonce: input.nonce }),
        at: toIso(deps.clock.now()),
      })),
      info: os.system.info.handler(() => deps.info()),
      boot: os.system.boot.handler(({ context }) => ({ hello: deps.hello(context.principal) })),
    },
    feed: {
      changes: os.feed.changes.handler(({ input, signal }) =>
        watchChanges(deps, input.after, signal),
      ),
    },
  });
}

export type KodaRouter = ReturnType<typeof createRouter>;
