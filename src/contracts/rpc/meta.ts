import type { ProcedureMeta } from '../procedure-meta';
import { agentsMeta, onboardingTeamMeta } from './agents';
import { conversationsMeta } from './conversations';
import { providersMeta } from './providers';
import { searchMeta } from './search';
import { settingsMeta } from './settings';
import { storageMeta } from './storage';
import { vaultMeta } from './vault';

/** Small control commands (`streams.*`): their inputs are a few ids. */
const SMALL_INPUT = 4_096;

/** L01 §3.3 procedures (`system.*`, `feed.*`, `streams.*`). Access follows L01 §3.3. */
export const l01Meta = {
  'system.ping': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.1' },
  'system.info': { kind: 'query', access: 'local-only', since: '0.1' },
  'system.hello': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.2' },
  'system.boot': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.1' },
  'system.health': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.2' },
  'system.activity': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.2' },
  'system.leaveSafeMode': {
    kind: 'command',
    access: 'local-only',
    since: '0.2',
    idempotent: true,
  },
  'system.v1.version': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: '0.2',
    frozen: 'system.v1',
  },
  'system.v1.metrics': {
    kind: 'query',
    access: 'remote-allowed',
    scope: 'read',
    since: '0.2',
    frozen: 'system.v1',
  },
  'feed.changes': { kind: 'stream', access: 'remote-allowed', scope: 'read', since: '0.1' },
  /** Stopping a stream is a "stop" (L02 §5.12) and writes nothing. */
  'streams.cancel': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'read',
    since: '0.2',
    idempotent: true,
    allowedWhileDraining: true,
    allowedAtCriticalDisk: true,
    maxInputBytes: SMALL_INPUT,
  },
  /** Flow control, writes nothing: a stream must keep flowing at `critical`. */
  'streams.ack': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'read',
    since: '0.2',
    idempotent: true,
    allowedWhileDraining: true,
    allowedAtCriticalDisk: true,
    maxInputBytes: SMALL_INPUT,
  },
} as const satisfies Record<string, ProcedureMeta>;

/**
 * Metadata of every procedure of `contract` (`rpc/index.ts`), keyed by path (L01 §3.2). The
 * contract test keeps the two equal; each module declares its entries next to its procedures.
 */
export const meta = {
  ...l01Meta,
  ...vaultMeta,
  ...agentsMeta,
  ...onboardingTeamMeta,
  ...conversationsMeta,
  ...settingsMeta,
  ...searchMeta,
  ...storageMeta,
  ...providersMeta,
} as const satisfies Record<string, ProcedureMeta>;

export type ProcedurePath = keyof typeof meta;

export function procedureMeta(path: string): ProcedureMeta | undefined {
  return Object.hasOwn(meta, path) ? meta[path as ProcedurePath] : undefined;
}

/**
 * `<path>@<since>` for every procedure of the contract. A Core advertises only the ones it serves
 * (`core/api/routes/shared.ts`); the mock Core, which serves all of them, uses this list.
 */
export function capabilities(): string[] {
  return Object.entries(meta).map(([path, m]) => `${path}@${m.since}`);
}
