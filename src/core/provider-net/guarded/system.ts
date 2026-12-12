import { systemResolver, type HostResolver } from '../egress';
import { createTransport, type ProxyConfig } from '../transport';
import { createGuardedFetch, type GuardedFetch, type GuardedFetchDeps } from './guarded-fetch';

/**
 * The production `GuardedFetch`: the system resolver and its own transport (own keep-alive pools,
 * never shared with the provider funnel), honouring `HTTPS_PROXY` / `NO_PROXY` as the Core's
 * environment gives them. `close()` drops the pooled sockets at shutdown.
 */
export function createSystemGuardedFetch(
  deps: Omit<GuardedFetchDeps, 'transport' | 'resolver'> & {
    proxy?: ProxyConfig | undefined;
    resolver?: HostResolver | undefined;
  },
): GuardedFetch & { close(): void } {
  const transport = createTransport(deps.proxy ?? {});
  const guarded = createGuardedFetch({
    ...deps,
    transport,
    resolver: deps.resolver ?? systemResolver,
  });
  return { fetch: guarded.fetch, close: () => transport.close() };
}
