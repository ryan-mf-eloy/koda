import type { PermissionMode } from '@koda/contracts/entities/common';
import type { EnforcementRowKey } from '@koda/contracts/entities/runtime';
import type { Db, ChangeFeed, EventStore } from '../../db';
import type { Clock, IdGenerator } from '../../kernel';
import type { RowMac } from '../../secrets';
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
