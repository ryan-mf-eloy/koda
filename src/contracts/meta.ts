import type { Principal } from './principal';

/**
 * Per-procedure metadata (L01 §3.2), zod-free so every client can read it. A contract test keeps
 * the keys of `meta` equal to the procedure paths of the `contract` router (`rpc/index.ts`).
 *
 * Only `kind`, `access`, `since` (and `scope` when not local-only) are required; every other field
 * has the default listed on it, applied by `resolveMeta`. Readers that need a default use
 * `resolveMeta(m)` rather than reading the optional field.
 */
export type ProcedureKind = 'query' | 'command' | 'stream';
export type ProcedureAccess = 'local-only' | 'remote-allowed' | 'remote-with-approval';

/** Device scopes (L24 §5.6): the scope a remote principal must hold to call the procedure. */
export type DeviceScope = 'read' | 'chat' | 'approve' | 'manage' | 'observe';
export const DEVICE_SCOPES: readonly DeviceScope[] = [
  'read',
  'chat',
  'approve',
  'manage',
  'observe',
];

/** Strictness order of L01 §3.2: `local-only` > `remote-with-approval` > `remote-allowed`. */
export const ACCESS_STRICTNESS: Readonly<Record<ProcedureAccess, number>> = {
  'remote-allowed': 0,
  'remote-with-approval': 1,
  'local-only': 2,
};

/** True when `tag` is at least as strict as `base` (an `accessFor` result must be, §5.9). */
export function isAtLeastAsStrict(tag: ProcedureAccess, base: ProcedureAccess): boolean {
  return ACCESS_STRICTNESS[tag] >= ACCESS_STRICTNESS[base];
}

/**
 * Input- or state-dependent tightening (L01 §3.2, §5.9). Pure. `input` is the parsed input,
 * `stored` the row the owner supplies through its `loadForAccess(input)` port (undefined when the
 * owner has none). Must return a tag at least as strict as `access`; a weaker one is a contract
 * bug and the middleware fails closed with `rpc.forbidden`.
 */
export type AccessFor = (input: unknown, stored: unknown, principal: Principal) => ProcedureAccess;

/** Change-feed topics a query depends on, in the L01 §5.8 grammar (topics.ts). Pure. */
export type TopicsFor = (input: unknown) => readonly string[];

/**
 * Declares a typed `accessFor`. The middleware calls it only with input already parsed by the
 * procedure's schema and with the owner's `loadForAccess` result, so the parameter types hold.
 */
export function defineAccessFor<I, S = undefined>(
  fn: (input: I, stored: S, principal: Principal) => ProcedureAccess,
): AccessFor {
  return fn as AccessFor;
}

/** Declares a typed `topics` function; called only with parsed input. */
export function defineTopics<I>(fn: (input: I) => readonly string[]): TopicsFor {
  return fn as TopicsFor;
}

interface ProcedureMetaFields {
  kind: ProcedureKind;
  /** Contract `<major>.<minor>` that introduced the procedure (capability check, §5.9). */
  since: string;
  /** Default: absent (no tightening). */
  accessFor?: AccessFor;
  /** Default: no topics. Queries list what invalidates them (L30). */
  topics?: TopicsFor;
  /** Default: `true` for queries and streams, `false` for commands. A command may be retried without a key. */
  idempotent?: boolean;
  /**
   * Default `false`. Input and output never logged, never in `detail` or traces, and never stored
   * outside the vault: no `idempotency_keys` row, no input hash (L01 §5.10; the list is L03 §3).
   */
  sensitive?: boolean;
  /** Default `false`. The query runs on a read-only worker connection (L02 §5.3). */
  heavy?: boolean;
  /** Default `false`. The command is still accepted while the Core is `draining` (L01 §4.2). */
  allowedWhileDraining?: boolean;
  /** Default `META_DEFAULTS.maxInputBytes` (1 MiB); above it the call fails `rpc.payload_too_large`. */
  maxInputBytes?: number;
  /** Server-side deadline. Default: queries 30 000, commands 60 000, streams none. */
  timeoutMs?: number;
  /** Member of the frozen subset, exempt from the contract-version check (§5.9). Default: absent. */
  frozen?: 'system.v1';
  /** The only procedures a `pairing` principal may call name it here (§5.9). Default: absent. */
  principals?: readonly 'pairing'[];
}

/** A non-`local-only` procedure must name the device scope that covers it (L01 §3.2, §10.10). */
export type ProcedureMeta = ProcedureMetaFields &
  (
    | { access: 'local-only'; scope?: never }
    | { access: 'remote-allowed' | 'remote-with-approval'; scope: DeviceScope }
  );

export const META_DEFAULTS = {
  maxInputBytes: 1_048_576,
  timeoutMs: { query: 30_000, command: 60_000, stream: null },
} as const;

/** `ProcedureMeta` with every default applied. */
export interface ResolvedProcedureMeta {
  kind: ProcedureKind;
  access: ProcedureAccess;
  scope: DeviceScope | null;
  since: string;
  accessFor: AccessFor | null;
  topics: TopicsFor;
  idempotent: boolean;
  sensitive: boolean;
  heavy: boolean;
  allowedWhileDraining: boolean;
  maxInputBytes: number;
  timeoutMs: number | null;
  frozen: 'system.v1' | null;
  principals: readonly 'pairing'[];
}

const NO_TOPICS: TopicsFor = () => [];

export function resolveMeta(m: ProcedureMeta): ResolvedProcedureMeta {
  return {
    kind: m.kind,
    access: m.access,
    scope: m.scope ?? null,
    since: m.since,
    accessFor: m.accessFor ?? null,
    topics: m.topics ?? NO_TOPICS,
    idempotent: m.idempotent ?? m.kind !== 'command',
    sensitive: m.sensitive ?? false,
    heavy: m.heavy ?? false,
    allowedWhileDraining: m.allowedWhileDraining ?? false,
    maxInputBytes: m.maxInputBytes ?? META_DEFAULTS.maxInputBytes,
    timeoutMs: m.timeoutMs ?? META_DEFAULTS.timeoutMs[m.kind],
    frozen: m.frozen ?? null,
    principals: m.principals ?? [],
  };
}

/** Small control commands (`streams.*`): their inputs are a few ids. */
const SMALL_INPUT = 4_096;

/** Procedures served today: exactly the paths of `contract` in `rpc/index.ts`. */
export const meta = {
  'system.ping': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.1' },
  'system.info': { kind: 'query', access: 'local-only', since: '0.1' },
  'system.boot': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.1' },
  'feed.changes': { kind: 'stream', access: 'remote-allowed', scope: 'read', since: '0.1' },
} as const satisfies Record<string, ProcedureMeta>;

/**
 * L01 M1 procedures declared in `rpc/system.ts` and `rpc/feed.ts` but not yet in the `contract`
 * router (the router and `rpc/index.ts` are the coordinator's). Wiring a procedure moves its entry
 * from here into `meta` in the same change; the contract test then covers it. Access follows L01
 * §3.3 (where the M1 breakdown table differs, the L-doc wins).
 */
export const pendingMeta = {
  'system.hello': { kind: 'query', access: 'remote-allowed', scope: 'read', since: '0.2' },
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
  'streams.cancel': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'read',
    since: '0.2',
    idempotent: true,
    allowedWhileDraining: true,
    maxInputBytes: SMALL_INPUT,
  },
  'streams.ack': {
    kind: 'command',
    access: 'remote-allowed',
    scope: 'read',
    since: '0.2',
    idempotent: true,
    allowedWhileDraining: true,
    maxInputBytes: SMALL_INPUT,
  },
} as const satisfies Record<string, ProcedureMeta>;

export type ProcedurePath = keyof typeof meta;
export type PendingProcedurePath = keyof typeof pendingMeta;

export function procedureMeta(path: string): ProcedureMeta | undefined {
  return Object.hasOwn(meta, path) ? meta[path as ProcedurePath] : undefined;
}

/** `capabilities` entries advertised by `system.hello`/`system.boot`: `<path>@<since>`. */
export function capabilities(): string[] {
  return Object.entries(meta).map(([path, m]) => `${path}@${m.since}`);
}
