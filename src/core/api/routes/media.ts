import type { KodaInputs, KodaOutputs } from '@koda/contracts/rpc';
import { notImplemented, type Implementer, type MaybePromise } from './shared';

/** L03 §3 `media.allowOnce` / `media.addHost` (click-to-load remote images), `core/media`. */
export interface MediaFacade {
  allowOnce(
    input: KodaInputs['media']['allowOnce'],
  ): MaybePromise<KodaOutputs['media']['allowOnce']>;
  addHost(input: KodaInputs['media']['addHost']): MaybePromise<KodaOutputs['media']['addHost']>;
}

export function mediaRoutes(os: Implementer, facade?: MediaFacade) {
  const f = facade;
  return {
    media: {
      allowOnce: os.media.allowOnce.handler(
        f ? ({ input }) => f.allowOnce(input) : notImplemented('media.allowOnce'),
      ),
      addHost: os.media.addHost.handler(
        f ? ({ input }) => f.addHost(input) : notImplemented('media.addHost'),
      ),
    },
  };
}
