import { binding } from './auth';
import { identity } from './identity';
import type { NativeConnectors, NativeContext, NativeDeps } from './ports';
import { guarded } from './request';
export type * from './ports';
export function createNativeConnectors(deps: NativeDeps): NativeConnectors {
  const closed = new AbortController();
  const identify = (ctx: NativeContext) => guarded(deps, ctx, closed.signal, identity);
  return {
    identity: identify,
    probeApi: identify,
    async test(ctx) {
      await identify(ctx);
    },
    async revoke(ctx) {
      const { method } = binding(deps, ctx);
      return method.type === 'cli' ? 'cli' : 'manual';
    },
    close() {
      closed.abort();
    },
  };
}
