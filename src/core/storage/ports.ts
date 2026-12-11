import type { Readable } from 'node:stream';
import type { BridgeParams, BridgeResult } from '@koda/contracts/host-bridge';
import type {
  DiskState,
  ImportReport,
  JobProgress,
  JobSnapshot,
  JobStatus,
  WipeStepResult,
} from '@koda/contracts/entities/storage';
import type { KodaError } from '../kernel';
import type { JsonValue, WriteTx } from '../db';

/**
 * Ports of the storage module (L02 M1): what it offers (`Jobs`, `Blobs`, `Backups`, the disk
 * guard) and the narrow interfaces it consumes from other modules, each with a fake in tests.
 */

// ---------------------------------------------------------------------------------------------
// Offered: jobs (L02 §2.2 `jobs`)

export interface JobRow {
  id: string;
  kind: string;
  payload: Record<string, JsonValue>;
  status: JobStatus;
  priority: number;
  runAt: number;
  attempts: number;
  maxAttempts: number;
  progress: JobProgress | null;
  dedupKey: string | null;
  portable: boolean;
  lastError: NonNullable<JobSnapshot['error']> | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
}

export interface EnqueueInput {
  kind: string;
  payload?: Record<string, JsonValue>;
  /** Not before; default now. */
  runAt?: number;
  priority?: number;
  maxAttempts?: number;
  /** At most one non-terminal job per key; a second enqueue returns the first. */
  dedupKey?: string;
  /** Kept in exports and by the sealing step (L02 §4.4 step 3). Default false. */
  portable?: boolean;
}

/** The durable queue (L02 §2.2, §5.7). Writes take their own transaction unless given one. */
export interface Jobs {
  enqueue(input: EnqueueInput, tx?: WriteTx): { id: string; deduped: boolean };
  get(id: string): JobRow | undefined;
  snapshot(id: string): JobSnapshot | undefined;
  /** Takes the due job with the highest priority (`queued` → `leased`). */
  leaseNext(): JobRow | undefined;
  setProgress(id: string, progress: JobProgress): void;
  complete(id: string): void;
  /** Retryable errors back off (`min(2^attempts s, 1 h) ± 20 %`) until `max_attempts` → `dead`. */
  fail(id: string, error: KodaError): void;
  cancel(id: string): void;
  /** Boot: every `leased` row returns to `queued` with `attempts + 1` (L02 §2.2, AC 25). */
  recoverLeased(): number;
  /** Retention (§5.7): done/cancelled after 7 days, failed/dead after 30. */
  prune(): number;
  /** Called after every committed change of a job, with its id. */
  onChange(listener: (id: string) => void): () => void;
}

export interface JobContext {
  setProgress(progress: JobProgress): void;
}

export type JobHandler = (job: JobRow, ctx: JobContext) => Promise<void> | void;

/** Runs due jobs one at a time on the Core thread (no read workers in M1). */
export interface JobRunner {
  register(kind: string, handler: JobHandler): void;
  /** Runs every due job now; resolves with the number run. */
  drain(): Promise<number>;
  /** Wakes the runner soon (after an enqueue). */
  poke(): void;
  start(): void;
  stop(): void;
}

// ---------------------------------------------------------------------------------------------
// Offered: blobs (L02 §5.6)

/** L02 §2.2 registered `blob_refs.owner_kind` values. */
export const BLOB_OWNER_KINDS = [
  'upload',
  'attachment',
  'derivative',
  'artifact_version',
  'knowledge_item',
  'template_skill',
  'audio_block',
  'skill_file',
  'tool_result',
  'file_preimage',
  'session_event',
  'compaction_summary',
  'turn_context',
  'avatar',
  'terminal_scrollback',
  'automation_payload',
  'export',
] as const;
export type BlobOwnerKind = (typeof BLOB_OWNER_KINDS)[number];

export interface BlobOwner {
  kind: BlobOwnerKind;
  id: string;
}

export interface BlobInfo {
  id: string;
  sizeBytes: number;
  mime: string;
  status: 'ok' | 'corrupt' | 'missing';
  zeroRefSince: number | null;
  refs: number;
}

export interface Blobs {
  /** Writes bytes (§5.6 write path) and adds `owner`'s ref in one transaction. */
  put(
    source: Readable | Uint8Array,
    owner: BlobOwner,
    options?: { mime?: string },
  ): Promise<{ id: string; sizeBytes: number }>;
  /** Writes a file only (import, §4.4 `preparing`); fails when its hash is not `expectedId`. */
  putFile(source: Readable, expectedId: string): Promise<void>;
  addRef(tx: WriteTx, blobId: string, owner: BlobOwner): void;
  removeRef(tx: WriteTx, blobId: string, owner: BlobOwner): void;
  info(id: string): BlobInfo | undefined;
  /** HostBridge `blobs.resolve` (§3, §5.6): only an `ok`, referenced blob with its file. */
  resolve(id: string): { path: string; mime: string; size: number } | undefined;
  pathOf(id: string): string;
  /** Re-hashes the file: `corrupt` on mismatch, `missing` when absent. */
  verify(id: string): Promise<'ok' | 'corrupt' | 'missing'>;
}

// ---------------------------------------------------------------------------------------------
// Offered: disk state (L02 §5.12) and the RPC disk guard

export interface DiskMonitor {
  freeBytes(): number | undefined;
  state(): DiskState;
  /** Fails `storage.disk_full` at `full` or `critical` (new blobs, backups, exports, imports). */
  assertWritable(): void;
}

// ---------------------------------------------------------------------------------------------
// Consumed

/** The HostBridge calls this module makes (L01 §3.6). */
export interface StorageBridge {
  call<M extends 'os.confirm' | 'loginItem.remove' | 'power.cancelAllWakes'>(
    method: M,
    params: BridgeParams<M>,
  ): Promise<BridgeResult<M>>;
}

/** L03 §5.8 path grants (P2). `redeem` fails `path.grant_invalid` on an unknown/reused token. */
export interface PathGrants {
  redeem(token: string, clientId: string): { path: string; kind: 'file' | 'directory' };
}

/** What the vault does on "delete everything" (P2): forget its in-memory key and caches. */
export interface VaultForget {
  forget(): Promise<void> | void;
}

/**
 * `import.sanitize` participants (L02 §5.10, L03 `COVERED_ROWS`). Empty in M1; each owner adds
 * one at its milestone. Runs inside the sanitizing transaction of `koda.db.next`.
 */
export interface ImportSanitizer {
  name: string;
  sanitize(conn: WriteTx['conn']): readonly ImportReport['disabled'][number][];
}

/** One wipe participant's outcome rows (L02 §5.11 steps 2–4, 6). */
export type WipeOutcome = readonly WipeStepResult[];

/**
 * Wipe participants of later milestones (L02 §5.11), each optional: L18 events, L15 MCP, L16
 * integrations, L24 remote devices, L24b hosts, L06 runs, L20 worktrees.
 */
export interface WipeParticipants {
  stopWork?(): Promise<void> | void;
  removeVendorHooks?(): Promise<WipeOutcome>;
  mcpRevokeAll?(): Promise<WipeOutcome>;
  integrationsRevokeAll?(): Promise<WipeOutcome>;
  devicesRevokeAll?(): Promise<WipeOutcome>;
  hostsWipeRemoteData?(): Promise<WipeOutcome>;
  removeWorktrees?(): Promise<WipeOutcome>;
}

/** Projection owners (L02 §2.4) answering `storage.rebuildProjections`. */
export type ProjectionRebuilders = Partial<Record<string, () => Promise<void> | void>>;

/** Asks the host to restart the Core (L02 §4.4 "Core restarts", §5.11). P1 owns the mechanics. */
export interface CoreRestart {
  request(reason: 'restore' | 'import' | 'wipe'): void;
}

/**
 * Crash injection (L02 AC 9, 20, 21): called at named points; a test throws to simulate a crash
 * there, or awaits to interleave two operations. Production passes none.
 */
export type FaultPoint = (point: string) => void | Promise<void>;

/** Settings this module reads (L26 registry keys `backup.*`, `workspaceFolder`). */
export interface StorageSettings {
  backupAuto(): boolean;
  backupKeep(): number;
  workspaceFolder(): Promise<string>;
}
