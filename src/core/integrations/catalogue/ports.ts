import type { ConnectMode } from '@koda/contracts/entities/integrations';
import type { ConnectionCaller } from '@koda/contracts/rpc/connection-service';

export interface IntegrationCatalogueDeps {
  source?: unknown;
  delivery?: 'm5' | 'm6' | 'm7';
  cliAvailable?(
    binary: 'gh' | 'glab',
    mode: ConnectMode,
    caller: ConnectionCaller,
  ): Promise<boolean>;
}
