import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { createInProcessClient, fakeHostBridge, openTestCore } from '../api/testing';
import { toKodaError } from '@koda/contracts/errors';
import { MIGRATIONS, migratedTestDb } from '../db/testing';
import { KodaError } from '../kernel';
import { tempDir, testKernel } from '../kernel/testing';
import { blobPath, storageLayout } from './layout';
import type { FaultPoint } from './ports';

/**
 * Each case boots one or more Cores on a real temp data dir and runs export/import jobs: tens of
 * milliseconds on Linux, seconds on a Windows runner (file I/O and the scanner), so these suites
 * get an explicit timeout instead of the 5 s default.
 */
const SLOW = { timeout: 30_000 };

/** Cores a case opened, closed before the temp dirs go: Windows cannot delete an open database. */
const opened: { close(): void }[] = [];

/** `t` with an idempotent `close`, closed in `afterEach` if the case did not get there. */
function tracked<T extends { close(): void }>(t: T): T {
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    t.close();
  };
  opened.push({ close });
  return { ...t, close };
}

/** A Core on `dir`, with native confirms answered Yes, path grants from `grants`, restarts logged. */
function boot(dir: string, fault?: FaultPoint) {
  const restarts: string[] = [];
  const t = tracked(
    openTestCore({}, dir, {
      ports: {
        clock: kernel.clock,
        ids: kernel.ids,
        hostBridge: fakeHostBridge({ 'os.confirm': () => ({ confirmed: true }) }),
      },
      storage: {
        restart: { request: (reason) => restarts.push(reason) },
        paths: {
          redeem(token) {
            const path = grants.get(token);
            if (!path) throw new KodaError('path.grant_invalid');
            return { path, kind: 'file' };
          },
        },
        osTmpDir: tmp.path,
        ...(fault ? { fault } : {}),
      },
    }),
  );
  return { t, client: createInProcessClient(t.core), restarts };
}

/** Runs the queued job to its end and returns its last snapshot. */
async function finish(client: KodaClient, jobId: string) {
  kernel.clock.advance(0);
  let status = '';
  for await (const frame of await client.jobs.watch({ jobId })) {
    if (frame.type === 'snapshot') status = frame.value.status;
  }
  return status;
}

function meta(dir: string, key: string): unknown {
  const conn = new Database(join(dir, 'koda.db'), { readonly: true });
  try {
    const row = conn.prepare('select value from kernel_meta where key = ?').pluck().get(key);
    return typeof row === 'string' ? JSON.parse(row) : row;
  } finally {
    conn.close();
  }
}

const grants = new Map<string, string>();
const grant = (path: string) => {
  const token = createHash('sha256').update(path).digest('base64url').slice(0, 22);
  grants.set(token, path);
  return token;
};
/** One kernel across "restarts": ids and time continue as they would on a real machine. */
let kernel: ReturnType<typeof testKernel>;
let data: ReturnType<typeof tempDir>;
let tmp: ReturnType<typeof tempDir>;
let out: ReturnType<typeof tempDir>;

beforeEach(() => {
  kernel = testKernel();
  data = tempDir();
  tmp = tempDir();
  out = tempDir();
  grants.clear();
});
afterEach(() => {
  for (const t of opened.splice(0)) t.close();
  data.cleanup();
  tmp.cleanup();
  out.cleanup();
});

const crash =
  (at: string): FaultPoint =>
  (point) => {
    if (point === at) throw new KodaError('core.internal', { detail: point, retryable: false });
  };

describe('restore (L02 §4.4, §5.8)', SLOW, () => {
  async function backupThenChange(fault?: FaultPoint) {
    const a = boot(data.path, fault);
    a.t.core.settings.set('theme', 'dark', 'system');
    const { value } = await a.client.storage.backup({});
    expect(await finish(a.client, value.jobId)).toBe('done');
    a.t.core.settings.set('theme', 'light', 'system');
    const { items } = await a.client.storage.listBackups({});
    const manual = items.find((b) => b.kind === 'manual');
    if (!manual) throw new Error('no manual backup');
    return { a, backupId: manual.id };
  }

  it('L02 AC 21: restore commits through the marker; the next boot runs the backup', async () => {
    const { a, backupId } = await backupThenChange();
    const epoch = meta(data.path, 'data.epoch');
    await a.client.storage.restore({ backupId, confirm: 'restore' });
    expect(a.restarts).toEqual(['restore']);
    a.t.close();
    const b = boot(data.path);
    expect(b.t.core.settings.get('theme')).toBe('dark');
    expect(existsSync(storageLayout(data.path).next)).toBe(false);
    b.t.close();
    expect(meta(data.path, 'data.epoch')).not.toBe(epoch);
    const kinds = await listKinds();
    expect(kinds).toContain('pre-restore');
  });

  for (const point of ['replace.afterStaging', 'replace.afterSealing']) {
    it(`L02 AC 21: a crash at ${point} boots the old database and leaves no koda.db.next`, async () => {
      const { a, backupId } = await backupThenChange(crash(point));
      const epoch = meta(data.path, 'data.epoch');
      const error = await a.client.storage
        .restore({ backupId, confirm: 'restore' })
        .catch((e: unknown) => toKodaError(e));
      expect(error).toBeInstanceOf(KodaError);
      expect(a.restarts).toEqual([]);
      a.t.close();
      const b = boot(data.path);
      expect(b.t.core.settings.get('theme')).toBe('light');
      expect(existsSync(storageLayout(data.path).next)).toBe(false);
      b.t.close();
      expect(meta(data.path, 'data.epoch')).toBe(epoch);
    });
  }

  it('L02 AC 21: a crash after the commit marker boots the restored database', async () => {
    const { a, backupId } = await backupThenChange(crash('replace.afterRename'));
    await a.client.storage.restore({ backupId, confirm: 'restore' }).catch(() => undefined);
    a.t.close();
    const b = boot(data.path);
    expect(b.t.core.settings.get('theme')).toBe('dark');
    expect(existsSync(storageLayout(data.path).replaceMarker)).toBe(false);
    b.t.close();
  });

  it('L02 AC 21: a backup older than kernel_m1 (no jobs table) restores and migrates at boot', async () => {
    // Review M1 #6: sealing touched `jobs` unconditionally and failed on the oldest heads.
    const old = migratedTestDb({ migrations: MIGRATIONS.slice(0, 1) });
    old.db.conn
      .prepare(
        "insert into settings (key, value, updated_at, updated_by) values ('theme', '\"dark\"', 1, 'system')",
      )
      .run();
    old.db.close();
    const a = boot(data.path);
    a.t.core.settings.set('theme', 'light', 'system');
    const manual = storageLayout(data.path).manual;
    mkdirSync(manual, { recursive: true });
    copyFileSync(old.file, join(manual, 'manual-20250101T000000000Z.db'));
    old.close();
    const { items } = await a.client.storage.listBackups({});
    const backup = items.find((b) => b.schemaHead === MIGRATIONS[0]?.id);
    if (!backup) throw new Error('no old backup');
    await a.client.storage.restore({ backupId: backup.id, confirm: 'restore' });
    expect(a.restarts).toEqual(['restore']);
    a.t.close();
    const b = boot(data.path);
    expect(b.t.core.settings.get('theme')).toBe('dark');
    b.t.close();
    const kinds = await listKinds();
    expect(kinds.filter((k) => k === 'pre-restore')).toHaveLength(1);
  });

  async function listKinds() {
    const c = boot(data.path);
    const { items } = await c.client.storage.listBackups({});
    c.t.close();
    return items.map((b) => b.kind);
  }
});

describe('export → import (L02 §5.10)', SLOW, () => {
  const BLOB = 'attachment bytes';
  const hex = createHash('sha256').update(BLOB).digest('hex');

  /** A source data dir with a setting, a blob (row, ref, file) and an agent workspace file. */
  async function exported(includeWorkspaceFiles = true) {
    const src = tempDir();
    const ws = join(src.path, 'workspace');
    const s = boot(src.path);
    s.t.core.settings.set('theme', 'dark', 'system');
    s.t.core.settings.set('workspaceFolder', ws, 'system');
    const file = blobPath(storageLayout(src.path), hex);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, BLOB);
    const conn = new Database(join(src.path, 'koda.db'));
    conn
      .prepare(
        "insert into blobs (id, size_bytes, mime, created_at) values (?, ?, 'text/plain', 1)",
      )
      .run(`blb_${hex}`, BLOB.length);
    conn.prepare("insert into blob_refs values (?, 'upload', 'upl_1', 1)").run(`blb_${hex}`);
    conn.close();
    mkdirSync(join(ws, 'agents', 'scout'), { recursive: true });
    writeFileSync(join(ws, 'agents', 'scout', 'AGENT.md'), '# scout');
    const zip = join(out.path, 'export.zip');
    const { value } = await s.client.storage.export({
      destination: grant(zip),
      includeWorkspaceFiles,
    });
    expect(await finish(s.client, value.jobId)).toBe('done');
    s.t.close();
    src.cleanup();
    return zip;
  }

  async function inspectAndImport(fault?: FaultPoint) {
    const zip = await exported();
    const a = boot(data.path, fault);
    const ws = join(data.path, 'ws-dest');
    a.t.core.settings.set('workspaceFolder', ws, 'system');
    a.t.core.settings.set('theme', 'light', 'system');
    const { value: inspected } = await a.client.storage.inspectImport({ archive: grant(zip) });
    const { value } = await a.client.storage.import({
      archiveId: inspected.archiveId,
      confirm: 'replace',
    });
    const status = await finish(a.client, value.jobId);
    return { a, status, ws };
  }

  it('L02 AC 13: an exported archive imports into a fresh data dir with the same rows', async () => {
    const { a, status, ws } = await inspectAndImport();
    expect(status).toBe('done');
    expect(a.restarts).toEqual(['import']);
    const instance = meta(data.path, 'instance.id');
    a.t.close();
    const b = boot(data.path);
    expect(b.t.core.settings.get('theme')).toBe('dark');
    const report = await b.client.storage.lastImportReport({});
    expect(report).not.toBeNull();
    b.t.close();
    // L02 AC 39: machine-local keys are this machine's, not the archive's.
    expect(meta(data.path, 'instance.id')).toBe(instance);
    expect(meta(data.path, 'backup.lastAt')).toBeUndefined();
    const file = blobPath(storageLayout(data.path), hex);
    expect(readFileSync(file, 'utf8')).toBe(BLOB);
    const imported = join(ws, 'agents', 'scout', 'AGENT.md');
    expect(readFileSync(imported, 'utf8')).toBe('# scout');
    if (process.platform !== 'win32') expect(statSync(imported).mode & 0o777).toBe(0o644);
  });

  for (const point of ['replace.afterStaging', 'replace.afterSealing']) {
    it(`L02 AC 21: an import killed at ${point} boots the old database`, async () => {
      const { a, status } = await inspectAndImport(crash(point));
      expect(status).toBe('failed');
      expect(a.restarts).toEqual([]);
      a.t.close();
      const b = boot(data.path);
      expect(b.t.core.settings.get('theme')).toBe('light');
      expect(existsSync(storageLayout(data.path).next)).toBe(false);
      expect(await b.client.storage.lastImportReport({})).toBeNull();
      b.t.close();
    });
  }

  it('L02 AC 13: a symlink in the target workspace never carries an imported file outside it', async () => {
    // Review M1 #12: mkdir -p and open() followed an existing link out of <workspace>/agents.
    const zip = await exported();
    const a = boot(data.path);
    const ws = join(data.path, 'ws-dest');
    const outside = join(out.path, 'outside');
    mkdirSync(join(ws, 'agents'), { recursive: true });
    mkdirSync(outside);
    // A junction on Windows: a directory link that needs no symlink privilege.
    symlinkSync(outside, join(ws, 'agents', 'scout'), 'junction');
    a.t.core.settings.set('workspaceFolder', ws, 'system');
    const { value: inspected } = await a.client.storage.inspectImport({ archive: grant(zip) });
    const { value } = await a.client.storage.import({
      archiveId: inspected.archiveId,
      confirm: 'replace',
    });
    expect(await finish(a.client, value.jobId)).toBe('done');
    a.t.close();
    expect(existsSync(join(outside, 'AGENT.md'))).toBe(false);
    const b = boot(data.path);
    const report = await b.client.storage.lastImportReport({});
    b.t.close();
    expect(report?.disabled).toContainEqual({
      kind: 'workspace_file',
      id: 'scout/AGENT.md',
      labelKey: 'storage.import.file_skipped',
    });
  });

  it('L02 AC 21: an import killed after the marker boots the imported database', async () => {
    const { a } = await inspectAndImport(crash('replace.afterRename'));
    a.t.close();
    const b = boot(data.path);
    expect(b.t.core.settings.get('theme')).toBe('dark');
    expect(await b.client.storage.lastImportReport({})).not.toBeNull();
    expect(existsSync(storageLayout(data.path).next)).toBe(false);
    b.t.close();
  });
});

describe('one replacement at a time (L02 §4.4; review M1 #7)', SLOW, () => {
  /** A fault point that holds the import at `replace.afterStaging` until released. */
  function gate() {
    let release!: () => void;
    let reached!: () => void;
    const atGate = new Promise<void>((r) => (reached = r));
    const fault: FaultPoint = (point) => {
      if (point !== 'replace.afterStaging') return undefined;
      reached();
      return new Promise<void>((r) => (release = r));
    };
    return { fault, atGate, release: () => release() };
  }

  /** A source archive, a backup of the target, and an import held at the gate. */
  async function heldImport() {
    const src = tempDir();
    const s = boot(src.path);
    s.t.core.settings.set('theme', 'dark', 'system');
    const zip = join(out.path, 'export.zip');
    const { value: exp } = await s.client.storage.export({ destination: grant(zip) });
    expect(await finish(s.client, exp.jobId)).toBe('done');
    s.t.close();
    src.cleanup();

    const g = gate();
    const a = boot(data.path, g.fault);
    const { value: backup } = await a.client.storage.backup({});
    expect(await finish(a.client, backup.jobId)).toBe('done');
    const { items } = await a.client.storage.listBackups({});
    const backupId = items[0]?.id ?? '';
    const { value: inspected } = await a.client.storage.inspectImport({ archive: grant(zip) });
    const { value } = await a.client.storage.import({
      archiveId: inspected.archiveId,
      confirm: 'replace',
    });
    const done = finish(a.client, value.jobId);
    await g.atGate;
    return { a, g, backupId, done };
  }

  it('a restore while an import runs, or while its marker waits, fails storage.busy (not retryable)', async () => {
    const { a, g, backupId, done } = await heldImport();
    const during = await a.client.storage
      .restore({ backupId, confirm: 'restore' })
      .catch((e: unknown) => toKodaError(e));
    expect(during).toMatchObject({ code: 'storage.busy', retryable: false });
    g.release();
    expect(await done).toBe('done');
    const after = await a.client.storage
      .restore({ backupId, confirm: 'restore' })
      .catch((e: unknown) => toKodaError(e));
    expect(after).toMatchObject({ code: 'storage.busy', retryable: false });
    expect(a.restarts).toEqual(['import']);
    a.t.close();
    const b = boot(data.path);
    expect(b.t.core.settings.get('theme')).toBe('dark');
    b.t.close();
  });

  it('a wipe waits for the import in flight, then supersedes it', async () => {
    const { a, g, done } = await heldImport();
    let wiped = false;
    const wipe = a.client.storage.wipe({ confirm: 'delete-all' }).then(() => (wiped = true));
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    expect(wiped).toBe(false);
    g.release();
    await wipe;
    void done; // the runner stopped: the import's lease is never completed in this process
    expect(a.restarts).toEqual(['import', 'wipe']);
    const marker = JSON.parse(readFileSync(storageLayout(data.path).replaceMarker, 'utf8')) as {
      op: string;
    };
    expect(marker.op).toBe('wipe');
    a.t.close();
  });
});
