import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import Database from 'better-sqlite3';
import type { ArchiveManifest } from '@koda/contracts/entities/storage';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import type { Db } from '../db';
import { KodaError, toIso, type Clock, type IdGenerator } from '../kernel';
import { fsyncDir, hashFile } from './blob-files';
import { blobHex, blobPath, type StorageLayout } from './layout';
import type { JobContext } from './ports';
import { writeZip, type ZipSource } from './zip-write';

/** L02 §5.10: tables emptied in the exported copy (storage-secrets #6). */
export const EXPORT_EMPTIED_TABLES = [
  'secrets',
  'vault_keys',
  'idempotency_keys',
  'change_feed',
  'processes',
  'remote_devices',
  'remote_pairings',
  'remote_push_subscriptions',
  'bridge_pairings',
  'bridge_codes',
  'secure_forms',
  'device_settings',
  'event_cursors',
] as const;

/** L02 §5.10: `kernel_meta` keys removed from the exported copy (storage-secrets #14). */
export const EXPORT_REMOVED_META_KEYS = [
  'guardrail.anchor',
  'vault.unlockAttempts',
  'import.lastReport',
];

export function tablesOf(conn: Database.Database): string[] {
  return conn
    .prepare(
      // `_` is a LIKE wildcard: escaped, so only SQLite's own `sqlite_` tables are left out.
      "select name from sqlite_schema where type = 'table' and name not like 'sqlite\\_%' escape '\\' order by name",
    )
    .pluck()
    .all() as string[];
}

/** Fails `storage.invalid_destination` for a path inside the data dir or in a missing folder. */
export function checkDestination(dataDir: string, dest: string): void {
  const parent = dirname(resolve(dest));
  if (!existsSync(parent)) throw new KodaError('storage.invalid_destination');
  const real = realpathSync(parent);
  const root = realpathSync(dataDir);
  if (real === root || real.startsWith(root + sep)) {
    throw new KodaError('storage.invalid_destination');
  }
}

/**
 * Builds the exported database in `dir` (L02 §5.10, core#36): `VACUUM INTO`, empty the excluded
 * tables with `secure_delete`, then `VACUUM` again so no freed page keeps old content.
 */
export function buildExportDb(db: Db, dir: string, extraTables: readonly string[]): string {
  const file = join(dir, 'koda.db');
  db.conn.prepare('VACUUM INTO ?').run(file);
  const conn = new Database(file);
  try {
    conn.pragma('trusted_schema = OFF');
    conn.pragma('journal_mode = DELETE');
    conn.pragma('secure_delete = ON');
    const present = new Set(tablesOf(conn));
    conn.transaction(() => {
      for (const table of new Set([...EXPORT_EMPTIED_TABLES, ...extraTables])) {
        if (present.has(table)) conn.prepare(`delete from "${table}"`).run();
      }
      conn.prepare("delete from jobs where not (status = 'queued' and portable = 1)").run();
      const del = conn.prepare('delete from kernel_meta where key = ?');
      for (const key of EXPORT_REMOVED_META_KEYS) del.run(key);
    })();
    conn.exec('VACUUM');
  } finally {
    conn.close();
  }
  return file;
}

function* workspaceFiles(root: string, base: string): Generator<{ file: string; rel: string }> {
  if (!existsSync(root)) return;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = join(root, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) yield* workspaceFiles(file, base);
    else if (entry.isFile()) yield { file, rel: relative(base, file).split(sep).join('/') };
  }
}

export interface ExportDeps {
  db: Db;
  clock: Clock;
  ids: IdGenerator;
  layout: StorageLayout;
  appVersion: string;
  schemaHead: () => string;
  extraExcludedTables: () => readonly string[];
  workspaceFolder: () => Promise<string>;
}

/** The `storage.export` job (L02 §5.10): writes `dest` and returns its size. */
export async function runExport(
  deps: ExportDeps,
  args: { dest: string; includeWorkspaceFiles: boolean },
  ctx: JobContext,
): Promise<number> {
  const { layout } = deps;
  checkDestination(layout.root, args.dest);
  const dir = join(layout.tmp, `export-${deps.ids.ulid()}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const part = `${args.dest}.part`;
  try {
    ctx.setProgress({ done: 0, total: null, phase: 'database' });
    const dbFile = buildExportDb(deps.db, dir, deps.extraExcludedTables());
    const conn = new Database(dbFile, { readonly: true });
    let counts: Record<string, number>;
    let blobIds: string[];
    try {
      counts = Object.fromEntries(
        tablesOf(conn).map((t) => [
          t,
          conn.prepare(`select count(*) from "${t}"`).pluck().get() as number,
        ]),
      );
      blobIds = conn.prepare("select id from blobs where status = 'ok'").pluck().all() as string[];
    } finally {
      conn.close();
    }
    const sources: ZipSource[] = [{ name: 'db/koda.db', file: dbFile }];
    for (const id of blobIds) {
      const hex = blobHex(id);
      const file = hex ? blobPath(layout, hex) : undefined;
      if (!hex || !file || !existsSync(file)) continue;
      sources.push({ name: `blobs/sha256/${hex.slice(0, 2)}/${hex.slice(2, 4)}/${hex}`, file });
    }
    if (args.includeWorkspaceFiles) {
      const agents = join(await deps.workspaceFolder(), 'agents');
      for (const { file, rel } of workspaceFiles(agents, agents)) {
        sources.push({ name: `workspace/agents/${rel}`, file });
      }
    }
    ctx.setProgress({ done: 0, total: sources.length, phase: 'hashing' });
    const entries: ArchiveManifest['entries'] = [];
    for (const source of sources) {
      const file = source.file ?? '';
      entries.push({
        path: source.name,
        sha256: await hashFile(file),
        bytes: lstatSync(file).size,
      });
    }
    const manifest: ArchiveManifest = {
      format: 1,
      appVersion: deps.appVersion,
      contractVersion: CONTRACT_VERSION,
      schemaHead: deps.schemaHead(),
      createdAt: toIso(deps.clock.now()),
      counts,
      entries,
    };
    ctx.setProgress({ done: 0, total: sources.length, phase: 'writing' });
    const manifestEntry: ZipSource = {
      name: 'manifest.json',
      bytes: new TextEncoder().encode(JSON.stringify(manifest)),
    };
    rmSync(part, { force: true });
    await writeZip(part, [manifestEntry, ...sources]);
    renameSync(part, args.dest);
    fsyncDir(dirname(args.dest));
    return statSync(args.dest).size;
  } finally {
    rmSync(part, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
}
