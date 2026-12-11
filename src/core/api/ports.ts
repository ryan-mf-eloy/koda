import type { BridgeParams, BridgeResult, CoreToMainMethod } from '@koda/contracts/host-bridge';
import type { DeviceScope } from '@koda/contracts/procedure-meta';
import type { Principal } from '@koda/contracts/principal';
import type { ProcedurePath } from '@koda/contracts/rpc';

/**
 * Ports of the composed Core (M1 breakdown §2.5). The host ones are injected by the host
 * (`core/host`) or by tests (`api/testing.ts` fakes); the RPC guards are filled by packages P1 and
 * P3 and default to no-ops (`port-defaults.ts`).
 */

// ---------------------------------------------------------------------------------------------
// Host ports

/**
 * Core → main calls of the HostBridge (L01 §3.6). The P1 implementation adds correlation ids and
 * the per-method timeout; a headless Core rejects every call with `core.no_host`.
 */
export interface HostBridge {
  call<M extends CoreToMainMethod>(method: M, params: BridgeParams<M>): Promise<BridgeResult<M>>;
}

/**
 * Wraps the vault's data key with an OS secret store (L03 §5.1; `safeStorage` through the bridge on
 * the desktop). Keys and wraps are base64. Linux CI has no secure keyring, so tests inject
 * `testKeyWrapper` (ADR 0002 consequences).
 */
export interface KeyWrapper {
  backend(): Promise<{ backend: string; asyncAvailable: boolean }>;
  wrap(key: string): Promise<string>;
  /** Fails `vault.unreadable` when `wrapped` was not made by this wrapper. */
  unwrap(wrapped: string): Promise<string>;
}

/** `git config --global` values the profile is created from (L26 §5.3); `null` when unset. */
export interface GitConfig {
  globalUser(): Promise<{ name: string | null; email: string | null }>;
}

export interface OsUserInfo {
  /** The OS account name. */
  username: string;
  /** The account's full name; `null` when the platform lookup has none (L26 §5.3). */
  fullName: string | null;
  homeDir: string;
}

/** The OS account the Core runs as (L26 §5.3 profile, home-relative setting defaults). */
export interface OsUser {
  info(): Promise<OsUserInfo>;
}

// ---------------------------------------------------------------------------------------------
// RPC guards (the interceptor's ports, L01 §5.9, §5.10)

/** Device scopes granted to a remote principal (L24 §5.6; host scopes L24b). */
export interface PrincipalScopes {
  scopesOf(principal: Principal): readonly DeviceScope[];
}

/** The `stored` row of an `accessFor` (L01 §3.2), from the owning module; `undefined` = none. */
export interface AccessLoader {
  load(path: ProcedurePath, input: unknown, principal: Principal): Promise<unknown>;
}

/** TODO(P1): idempotency store (L01 §5.10). The interceptor does not call it yet. */
export interface IdempotencyStore {
  /** A stored result for this key, or `undefined` to run the command. */
  lookup(args: {
    key: string;
    principal: Principal;
    path: ProcedurePath;
    input: unknown;
  }): Promise<{ result: unknown } | undefined>;
}

/** TODO(P1): stream registry and credit (L01 §5.7). The interceptor does not call it yet. */
export interface StreamCredit {
  /** Registers a stream subscription; the returned function releases it. */
  open(args: { principal: Principal; clientId: string; path: ProcedurePath }): () => void;
}

/** Disk state for the `allowedAtCriticalDisk` gate (L02 §5.12); `full` reads as `low` here. */
export interface DiskGuard {
  state(): 'ok' | 'low' | 'critical';
}

/** TODO(P1): per-client rate limit (L01 §5.10). Not called yet. */
export interface RateLimiter {
  /** `null` when the call may run, else the wait before retrying, in ms. */
  take(principal: Principal, clientId: string): number | null;
}

export interface RpcGuards {
  scopes: PrincipalScopes;
  accessLoader: AccessLoader;
  idempotency: IdempotencyStore;
  streams: StreamCredit;
  disk: DiskGuard;
  rateLimit: RateLimiter;
}
