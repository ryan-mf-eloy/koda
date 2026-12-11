import { bridgeKeyWrapper, createRedactor, createSecrets, redactingLogger } from '../../secrets';
import type { Secrets } from '../../secrets';
import { noHostBridge } from '../port-defaults';
import type { Kernel } from './types';

/**
 * Step 2 of the M1 breakdown §2.5 (L03 M1): the vault, the secret store, Secure Form, folder trust
 * and path grants. The redactor is shared by the module and its logger: every value the vault
 * learns is masked in the lines `core/secrets` writes (L03 §5.6).
 */
export function buildSecrets(k: Kernel): Secrets {
  const { ports } = k;
  const redactor = createRedactor();
  return createSecrets({
    db: k.db,
    feed: k.feed,
    events: k.events,
    meta: k.meta,
    clock: k.clock,
    ids: k.ids,
    logger: redactingLogger(k.logger.child({ module: 'secrets' }), redactor),
    bridge: ports.hostBridge ?? noHostBridge,
    keyWrapper:
      ports.keyWrapper ?? (ports.hostBridge ? bridgeKeyWrapper(ports.hostBridge) : undefined),
    dataDir: k.opened.layout.root,
    homeDir: async () => (await ports.osUser.info()).homeDir,
    platform: ports.runtime.platform,
    redactor,
    safeMode: k.config.safeMode,
  });
}
