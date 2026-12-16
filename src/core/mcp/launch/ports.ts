import type { McpServerDraft } from '@koda/contracts/entities/mcp';
import type { RandomSource, IdGenerator } from '../../kernel';
import type { EgressListener } from '../../egress-proxy';
import type { Sandbox } from '../../sandbox';
import type { ConnectionTransport } from '../../provider-net';
import type { SpawnedProcess } from '../../processes';
import type { McpAuthorization, McpDialer, McpLauncher, McpPeer, McpServerPolicy } from '../ports';
import type { RuntimeTarget } from '../runtime-pins';
import type { CommandDeps } from './commands';
import type { Credentials } from './fields';
import type { masked } from './views';
import type { Store, Locks, Pins } from './records';

export interface LaunchManager extends McpLauncher {
  oauthServer(
    serverId: string,
  ): Promise<{ resource: string; allowedOrigins: readonly string[]; configHash: string }>;
  confirmOAuthOrigin(serverId: string, configHash: string, origin: string): Promise<string>;
}
export interface HostLaunch {
  review(
    draft: McpServerDraft,
    signal: AbortSignal,
  ): Promise<{ launch: NonNullable<McpServerDraft['launch']>; pins: Pins }>;
  start(
    server: { id: string; config: ReturnType<typeof masked>; pins: Pins },
    values: { args: string[]; env: Record<string, string> },
    signal: AbortSignal,
  ): Promise<SpawnedProcess>;
}
export interface McpLauncherDeps extends CommandDeps, Store, Credentials {
  ids: IdGenerator;
  random: RandomSource;
  logs: string;
  home: string;
  /** Optional canonical boundary for isolated import fixtures. */
  importRoot?: string;
  locks: Locks;
  transport: ConnectionTransport;
  target: RuntimeTarget;
  preferManaged(): boolean;
  sandbox: Pick<Sandbox, 'status' | 'reason'>;
  openEgress(
    serverId: string,
    hosts: readonly string[],
  ): Promise<Pick<EgressListener, 'port' | 'proxyUrl' | 'close'>>;
  authorization: Pick<McpAuthorization, 'headers' | 'revoke'>;
  dialer: McpDialer;
  listDraftTools(
    peer: McpPeer,
    signal: AbortSignal,
  ): Promise<{ name: string; description: string }[]>;
  onReady(peer: McpPeer, policy: McpServerPolicy): Promise<void>;
  onInvalidate(serverId: string): void;
  projects(): readonly { id: string; path: string }[];
  host?: HostLaunch;
}
