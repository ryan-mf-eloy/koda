import type { ChangeOp } from '@koda/contracts/rpc';
import type { Principal } from '@koda/contracts/principal';
import type Database from 'better-sqlite3';

/** Interfaces the db module offers to the rest of the Core. */

/** A write transaction in progress on the single writer connection (L02 §5.3). */
export interface WriteTx {
  readonly conn: Database.Database;
  /** Runs after COMMIT (never after a rollback). */
  afterCommit(fn: () => void): void;
}

export interface Db {
  /** The writer connection; use for point reads. Writes go through `write`. */
  readonly conn: Database.Database;
  /** Runs `fn` synchronously inside `BEGIN IMMEDIATE … COMMIT`. `fn` must not be async. */
  write<T>(fn: (tx: WriteTx) => T): T;
  close(): void;
}

export interface ChangeEntry {
  /** A collection topic (L01 §5.8), e.g. `settings`, `agents`. */
  topic: string;
  /** `null` = the whole collection. */
  entityId: string | null;
  op: ChangeOp;
}

export interface ChangeRow extends ChangeEntry {
  seq: number;
}

export type FeedRead =
  { type: 'items'; items: ChangeRow[]; cursor: number } | { type: 'resync'; head: number };

/** The global change feed (L01 §5.8). */
export interface ChangeFeed {
  /** Appends rows inside `tx`; returns the seq of the last row. */
  append(tx: WriteTx, entries: readonly ChangeEntry[]): number;
  /** Newest seq ever assigned (0 when none), including pruned rows. */
  head(): number;
  /** Rows with `seq > after`, oldest first, or `resync` when `after` is no longer held. */
  read(after: number, limit?: number): FeedRead;
  /** Deletes rows older than `maxAgeMs`, always keeping the newest `keepNewest`. */
  prune(options?: { maxAgeMs?: number; keepNewest?: number }): number;
}

/** L01 §3.2 command envelope. */
export interface CommandResult<T> {
  value: T;
  changeSeq: number;
}

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Workspace settings rows (L02 §2.2). Keys, schemas and defaults are L26's registry. */
export interface SettingsRepository {
  get(key: string): JsonValue | undefined;
  all(): Record<string, JsonValue>;
  set(key: string, value: JsonValue, principal: Principal): CommandResult<JsonValue>;
}

export interface KernelMeta {
  get(key: string): JsonValue | undefined;
  set(tx: WriteTx, key: string, value: JsonValue): void;
}

export interface DomainEventInput {
  name: string;
  principal: Principal;
  payload?: Record<string, JsonValue>;
  audit?: boolean;
  entityKind?: string;
  entityId?: string;
}

/** Persisted domain events (L02 §2.2 `events`). */
export interface EventStore {
  append(tx: WriteTx, event: DomainEventInput): { id: string; seq: number };
}
