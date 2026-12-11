import type { Principal } from '@koda/contracts/principal';
import type { Boot, Hello, SystemInfo } from '@koda/contracts/rpc';
import { toIso, type Clock, type EventBus, type KernelEvents } from '../../kernel';
import type { ChangeFeed } from '../../db';
import { watchChanges } from '../feed-stream';
import { notImplemented, type Implementer, type MaybePromise } from './shared';

/**
 * Package P1 (L01 §3.3): `system.*`, `feed.*`, `streams.*`. Unlike the module facades this one is
 * always present: compose builds it from the kernel, the change feed and the boot aggregator.
 */
export interface SystemFacade {
  clock: Clock;
  bus: EventBus<KernelEvents>;
  feed: ChangeFeed;
  info(): SystemInfo;
  hello(principal: Principal): Hello;
  boot(principal: Principal): MaybePromise<Boot>;
}

export function systemRoutes(os: Implementer, system: SystemFacade) {
  return {
    system: {
      ping: os.system.ping.handler(({ input }) => ({
        ok: true as const,
        ...(input.nonce === undefined ? {} : { nonce: input.nonce }),
        at: toIso(system.clock.now()),
      })),
      info: os.system.info.handler(() => system.info()),
      hello: os.system.hello.handler(notImplemented('system.hello')),
      boot: os.system.boot.handler(({ context }) => system.boot(context.principal)),
      health: os.system.health.handler(notImplemented('system.health')),
      activity: os.system.activity.handler(notImplemented('system.activity')),
      leaveSafeMode: os.system.leaveSafeMode.handler(notImplemented('system.leaveSafeMode')),
      v1: {
        version: os.system.v1.version.handler(notImplemented('system.v1.version')),
        metrics: os.system.v1.metrics.handler(notImplemented('system.v1.metrics')),
      },
    },
    feed: {
      changes: os.feed.changes.handler(({ input, signal }) =>
        watchChanges(system, input.after, signal),
      ),
    },
    streams: {
      cancel: os.streams.cancel.handler(notImplemented('streams.cancel')),
      ack: os.streams.ack.handler(notImplemented('streams.ack')),
    },
  };
}
