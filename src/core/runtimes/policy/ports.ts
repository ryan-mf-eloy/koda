import type { PermissionMode } from '@koda/contracts/entities/common';
import type { EnforcementRowKey } from '@koda/contracts/entities/runtime';
import type { Db, ChangeFeed, EventStore, WriteTx } from '../../db';
import type { SessionLog } from '../../engine';
import type { Clock, IdGenerator } from '../../kernel';
import type { RowMac } from '../../secrets';
import type { createRuntimeInstalls, InstallFacts } from '../install';
import type { createRuntimePolicy } from './consent';
import type { HostRuntimeBundle } from './host-bundle';
import type { ExternalKind, RuntimesService } from '../ports';

export type PolicyTarget = Parameters<RuntimesService['acknowledgeFullAccess']>[0]['target'];
export interface PolicyFacts {
  runtime: ExternalKind;
  targetKey: string;
  agentId: string;
  mode: PermissionMode;
  mediation: 'http-hook' | 'helper' | 'none' | 'handler' | 'acp';
  sandboxed: boolean;
  systemLogin: boolean;
  bridge: boolean;
  reportsUsage: boolean;
  ackVersion: number;
  externalAcks: unknown;
  /** Only improvements verified by the bundled registry for this target. */
  verified?: readonly EnforcementRowKey[];
}
export interface RunCaps {
  unattended?: boolean;
  tainted?: boolean;
  device?: boolean;
  external?: boolean;
}
export interface PolicyDeps {
  db: Db;
  feed: ChangeFeed;
  events: EventStore;
  clock: Clock;
  ids: IdGenerator;
  rowMac: RowMac;
  platform: string;
  resolve(target: PolicyTarget): PolicyFacts;
  revoked(runtime: ExternalKind, targetKey: string): void;
}

export interface HostRuntimeSelection extends Pick<
  InstallFacts,
  'credentialId' | 'installation' | 'revision'
> {
  runId: string;
  sessionId: string;
  agentId: string;
  hostId: string;
}
interface HostRuntimePeer {
  installs: Pick<ReturnType<typeof createRuntimeInstalls>, 'hostFacts'>;
  /** Each peer pins its own installation revision before dispatch or admission. */
  select(runId: string): HostRuntimeSelection;
  /** Use the verified desktop snapshot, including any stricter caps since dispatch. */
  permissions(runId: string): Pick<PolicyFacts, 'mode' | 'externalAcks'> & { caps: RunCaps };
}
export interface HostRuntimeDispatchDeps extends HostRuntimePeer {
  policy: Pick<ReturnType<typeof createRuntimePolicy>, 'dispatch'>;
}
export interface HostRuntimeAcceptanceDeps extends HostRuntimePeer {
  /** The authenticated link's current dispatch for the run, independent of the received payload. */
  authorized(runId: string): HostRuntimeBundle;
  db: Pick<Db, 'write'>;
  /** The run owner records the mode once, only for the same pending start. */
  admit(tx: WriteTx, target: HostRuntimeSelection, mode: PermissionMode): boolean;
  log: Pick<SessionLog, 'append'>;
  rowMac: RowMac;
}
