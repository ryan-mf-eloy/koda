import {
  copyFileSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  openSync,
  fsyncSync,
  closeSync,
} from 'node:fs';
import Database from 'better-sqlite3';
import * as z from 'zod';
import type { ImportReport, WipeStepResult } from '@koda/contracts/entities/storage';
import { WipeStepResultSchema } from '@koda/contracts/entities/storage';
import { parseEventPayload, type EventName } from '@koda/contracts/events';
import { KodaError, toIso, type Clock, type IdGenerator } from '../kernel';
import { fsyncDir } from './blob-files';
import type { StorageLayout } from './layout';
import type { ImportSanitizer } from './ports';

/**
 * Database replacement (L02 §4.4) for restore and import. `koda.db.next` is staged, checked,
 * sanitized and sealed while the current database stays open; the commit point is the replace
 * marker, written atomically. The rename itself runs at the next boot, before the database opens
 * (`applyPendingReplacement`), because the Core's writer connection and its prepared statements
 * cannot be closed under the running modules (M1: the Core restarts right after). A crash before
 * the marker boots the old database and deletes `koda.db.next`; after it, the new one.
 */

const MarkerSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('swap') }),
  z.object({ op: z.literal('wipe'), results: z.array(WipeStepResultSchema).max(256) }),
]);
export type ReplaceMarker = z.infer<typeof MarkerSchema>;

function fsyncFile(path: string): void {
  const fd = openSync(path, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Writes `marker` atomically (temp + fsync + rename + directory fsync). */
export function writeMarker(layout: StorageLayout, marker: ReplaceMarker): void {
  const tmp = `${layout.replaceMarker}.tmp`;
  writeFileSync(tmp, JSON.stringify(marker), { mode: 0o600 });
  fsyncFile(tmp);
  renameSync(tmp, layout.replaceMarker);
  fsyncDir(layout.root);
}

function readMarker(layout: StorageLayout): ReplaceMarker | undefined {
  if (!existsSync(layout.replaceMarker)) return undefined;
  try {
    const parsed = MarkerSchema.safeParse(JSON.parse(readFileSync(layout.replaceMarker, 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function removeDbFiles(layout: StorageLayout): void {
  for (const suffix of ['-wal', '-shm']) rmSync(layout.db + suffix, { force: true });
}

/**
 * Boot step, before the database opens (L02 §4.4 `swapping`, `any`): completes a committed swap
 * or a wipe, deletes an uncommitted `koda.db.next`. Returns the wipe's results so the fresh
 * database can record `storage.wiped`, or `undefined`.
 */
export function applyPendingReplacement(layout: StorageLayout): WipeStepResult[] | undefined {
  rmSync(`${layout.replaceMarker}.tmp`, { force: true });
  const marker = readMarker(layout);
  let wiped: WipeStepResult[] | undefined;
  if (marker?.op === 'swap' && existsSync(layout.next)) {
    removeDbFiles(layout);
    renameSync(layout.next, layout.db);
    fsyncDir(layout.root);
  } else if (marker?.op === 'wipe') {
    removeDbFiles(layout);
    rmSync(layout.db, { force: true });
    wiped = marker.results;
  }
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    rmSync(layout.next + suffix, { force: true });
  }
  rmSync(layout.replaceMarker, { force: true });
  fsyncDir(layout.root);
  return wiped;
}

export interface SealOptions {
  source: 'restore' | 'import';
  /** The replaced database's `instance.id` (L02 §4.4 step 8). */
  instanceId: string;
  sanitizers: readonly ImportSanitizer[];
  /** Restore: devices revoked by L24's `sealRestore` (none before M10). */
  devicesRevoked?: number;
}

/** Copies `source` to `koda.db.next`, fsyncs it and checks it (`db.corrupt` on failure). */
export function stageNext(layout: StorageLayout, source: string): void {
  rmSync(layout.next, { force: true });
  copyFileSync(source, layout.next);
  fsyncFile(layout.next);
  const conn = new Database(layout.next, { fileMustExist: true });
  try {
    conn.pragma('trusted_schema = OFF');
    const result = conn.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new KodaError('db.corrupt', { detail: 'staged database' });
  } catch (error) {
    rmSync(layout.next, { force: true });
    if (error instanceof KodaError) throw error;
    throw new KodaError('db.corrupt', { detail: 'staged database unreadable' });
  } finally {
    conn.close();
  }
}

function insertEvent(
  conn: Database.Database,
  deps: { clock: Clock; ids: IdGenerator },
  name: EventName,
  payload: unknown,
): void {
  const parsed = parseEventPayload(name, payload);
  if (!parsed.success) throw new KodaError('core.internal', { detail: `invalid ${name}` });
  conn
    .prepare(
      `insert into events (id, name, at, principal, audit, payload) values (?, ?, ?, 'local-desktop', 1, ?)`,
    )
    .run(deps.ids.next('evt'), name, deps.clock.now(), JSON.stringify(parsed.data));
}

/**
 * The `sanitizing` (import) and `sealing` steps (L02 §4.4, §5.10) in one transaction of
 * `koda.db.next`. M1 tables only: steps 1–2 and 4–7 name tables of later milestones (runs,
 * approvals, automations, processes, guardrail rows, devices) and join with them.
 */
export function sealNext(
  layout: StorageLayout,
  deps: { clock: Clock; ids: IdGenerator },
  options: SealOptions,
): ImportReport {
  const conn = new Database(layout.next, { fileMustExist: true });
  try {
    conn.pragma('trusted_schema = OFF');
    conn.pragma('foreign_keys = ON');
    conn.pragma('journal_mode = DELETE');
    const now = deps.clock.now();
    const report = conn.transaction((): ImportReport => {
      const disabled = options.sanitizers.flatMap((s) => [...s.sanitize(conn)]);
      const report: ImportReport = {
        source: options.source,
        importedAt: toIso(now),
        disabled,
        endpoints: [],
        devicesRevoked: options.devicesRevoked ?? 0,
      };
      const meta = conn.prepare(
        `insert into kernel_meta (key, value, updated_at) values (?, ?, ?)
         on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`,
      );
      meta.run('import.lastReport', JSON.stringify(report), now);
      // Step 3: jobs that belong to the source machine's process.
      conn.prepare("delete from jobs where portable = 0 or status = 'leased'").run();
      // Step 8: machine-local keys.
      conn
        .prepare(
          "delete from kernel_meta where key like 'boot.%' or key in ('backup.lastAt', 'recount.lastAt')",
        )
        .run();
      meta.run('instance.id', JSON.stringify(options.instanceId), now);
      meta.run('data.epoch', JSON.stringify(deps.ids.ulid()), now);
      if (options.source === 'import') {
        insertEvent(conn, deps, 'storage.imported', { disabledCount: disabled.length });
      } else {
        insertEvent(conn, deps, 'storage.restored', {
          resetCount: disabled.length,
          devicesRevoked: report.devicesRevoked,
        });
      }
      return report;
    })();
    return report;
  } finally {
    conn.close();
  }
}
