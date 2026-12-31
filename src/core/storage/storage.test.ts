import { existsSync, openSync, readFileSync, statSync, closeSync, writeSync } from 'node:fs';
import { join, relative } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import { meta as procedureMetas } from '@koda/contracts/meta';
import { createInProcessClient, fakeHostBridge, openTestCore } from '../api/testing';
import { createEventCursors, createEventStore } from '../db';
import { migratedTestDb } from '../db/testing';
import { tempDir, testKernel } from '../kernel/testing';
import { pruneKernelTables, RETENTION } from './maintenance';

let kernel: ReturnType<typeof testKernel>;
let tmp: ReturnType<typeof tempDir>;
let free: number | undefined;
const MIB = 1024 * 1024;

function boot(dir: string) {
  const bridge = fakeHostBridge({ 'os.confirm': () => ({ confirmed: true }) });
  const t = openTestCore({}, dir, {
    ports: { clock: kernel.clock, ids: kernel.ids, hostBridge: bridge, freeDiskBytes: () => free },
    storage: { osTmpDir: tmp.path },
  });
  return { t, client: createInProcessClient(t.core), bridge };
}

const failure = (p: Promise<unknown>) =>
  p.then(
    () => undefined,
    (e: unknown) => toKodaError(e),
  );

beforeEach(() => {
  kernel = testKernel();
  tmp = tempDir();
  free = undefined;
});
afterEach(() => tmp.cleanup());

describe('directories (L02 §5.1)', () => {
  it.skipIf(process.platform === 'win32')(
    'L02 AC 1: data dir 0700, koda.db 0600, run temp root outside the data dir with 0700',
    () => {
      const dir = join(tmp.path, 'fresh');
      const { t } = boot(dir);
      expect(statSync(dir).mode & 0o777).toBe(0o700);
      expect(statSync(join(dir, 'koda.db')).mode & 0o777).toBe(0o600);
      const conn = new Database(join(dir, 'koda.db'), { readonly: true });
      const raw = conn.prepare("select value from kernel_meta where key = 'instance.id'").pluck();
      const instance = JSON.parse(raw.get() as string) as string;
      conn.close();
      const runTemp = join(tmp.path, `koda-${instance.slice(0, 8)}`);
      expect(statSync(runTemp).mode & 0o777).toBe(0o700);
      expect(relative(dir, runTemp).startsWith('..')).toBe(true);
      t.close();
    },
  );
});

describe('disk guard (L02 §5.12)', () => {
  /** Lets the time go on and waits until the free space was looked at. */
  async function passOf(t: ReturnType<typeof boot>['t'], ms: number) {
    kernel.clock.advance(ms);
    await expect
      .poll(() =>
        t.core.db.conn
          .prepare("select count(*) from jobs where kind = 'storage.disk' and run_at > ?")
          .pluck()
          .get(kernel.clock.now()),
      )
      .toBe(1);
  }

  it('a disk that is almost full is told once per day', async () => {
    const { t } = boot(join(tmp.path, 'data'));
    const told = () =>
      t.core.db.conn
        .prepare("select payload from events where name = 'storage.disk_low'")
        .pluck()
        .all();
    const pass = (ms: number) => passOf(t, ms);
    free = 5_000 * MIB;
    await pass(60_000);
    expect(told()).toEqual([]);
    free = 900 * MIB;
    await pass(600_000);
    await pass(600_000);
    expect(told()).toEqual([JSON.stringify({ freeBytes: 900 * MIB })]);
    await pass(86_400_000);
    expect(told()).toHaveLength(2);
    t.close();
  });

  it('R5401: tells that there is space again, and then a full disk is news at once', async () => {
    const { t } = boot(join(tmp.path, 'data'));
    const told = () =>
      t.core.db.conn
        .prepare("select name from events where name like 'storage.disk%' order by seq")
        .pluck()
        .all();
    const pass = (freeBytes: number, ms = 600_000) => {
      free = freeBytes;
      return passOf(t, ms);
    };
    await pass(5_000 * MIB, 60_000);
    await pass(900 * MIB);
    // Just over the limit is not yet the end of it.
    await pass(2_100 * MIB);
    expect(told()).toEqual(['storage.disk_low']);
    await pass(3_000 * MIB);
    await pass(3_000 * MIB);
    expect(told()).toEqual(['storage.disk_low', 'storage.disk_recovered']);
    await pass(900 * MIB);
    expect(told()).toHaveLength(3);
    t.close();
  });

  it('L02 AC 15: at 50 MiB commands fail db.readonly; storage.deleteBackup still runs', async () => {
    const data = tempDir();
    const a = boot(data.path);
    const { value } = await a.client.storage.backup({});
    kernel.clock.advance(0);
    for await (const frame of await a.client.jobs.watch({ jobId: value.jobId })) void frame;
    const { items } = await a.client.storage.listBackups({});
    const manual = items.find((b) => b.kind === 'manual');
    free = 50 * MIB;
    kernel.clock.advance(60_000);
    expect((await failure(a.client.storage.backup({})))?.code).toBe('db.readonly');
    expect((await failure(a.client.storage.checkIntegrity({})))?.code).toBe('db.readonly');
    await expect(a.client.storage.stats({})).resolves.toMatchObject({ diskState: 'critical' });
    const grant = { host: 'secure.gravatar.com' };
    await expect(a.client.media.removeHost(grant)).resolves.toMatchObject({ value: { ok: true } });
    expect((await failure(a.client.media.addHost(grant)))?.code).toBe('db.readonly');
    expect((await a.client.media.listHosts({})).items.map((row) => row.host)).not.toContain(
      grant.host,
    );
    if (!manual) throw new Error('no manual backup');
    await expect(a.client.storage.deleteBackup({ id: manual.id })).resolves.toMatchObject({
      value: { ok: true },
    });
    a.t.close();
    data.cleanup();
  });

  it('storage.stats reports freeDiskBytes null when the volume cannot be measured', async () => {
    const data = tempDir();
    const a = boot(data.path);
    await expect(a.client.storage.stats({})).resolves.toMatchObject({ freeDiskBytes: null });
    free = 900 * MIB;
    kernel.clock.advance(60_000);
    await expect(a.client.storage.stats({})).resolves.toMatchObject({ freeDiskBytes: 900 * MIB });
    a.t.close();
    data.cleanup();
  });

  it('L02 AC 15: at 400 MiB backups fail storage.disk_full', async () => {
    const data = tempDir();
    free = 400 * MIB;
    const a = boot(data.path);
    expect((await failure(a.client.storage.backup({})))?.code).toBe('storage.disk_full');
    a.t.close();
    data.cleanup();
  });

  it('L02 AC 15: the procedures declaring allowedAtCriticalDisk are exactly the §5.12 list', () => {
    const doc = readFileSync(join(process.cwd(), 'docs/spec/logic/L02-storage.md'), 'utf8');
    const section = doc.slice(
      doc.indexOf('The members declared at M1'),
      doc.indexOf('Later milestones add theirs'),
    );
    const listed = [...section.matchAll(/`([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)+)`/g)]
      .map((m) => m[1])
      .sort();
    const declared = Object.entries(procedureMetas)
      .filter(([, m]) => (m as { allowedAtCriticalDisk?: boolean }).allowedAtCriticalDisk)
      .map(([path]) => path)
      .sort();
    expect(declared).toEqual(listed);
  });
});

describe('integrity (L02 §5.9)', () => {
  it('L02 AC 17: after an unclean shutdown quick_check runs; a corrupted file emits storage.integrity_failed', async () => {
    const data = tempDir();
    const a = boot(data.path);
    a.t.close();
    const file = join(data.path, 'koda.db');
    const conn = new Database(file);
    conn.exec(`create table fixture (a text); create index fixture_a on fixture (a);`);
    const insert = conn.prepare('insert into fixture values (?)');
    for (let i = 0; i < 200; i++) insert.run(`row-${i}`);
    conn
      .prepare("update kernel_meta set value = '\"running\"' where key = 'boot.lastShutdown'")
      .run();
    const root = conn
      .prepare("select rootpage from sqlite_schema where name = 'fixture_a'")
      .pluck()
      .get() as number;
    const pageSize = conn.pragma('page_size', { simple: true }) as number;
    conn.pragma('wal_checkpoint(TRUNCATE)');
    conn.pragma('journal_mode = DELETE');
    conn.close();
    const fd = openSync(file, 'r+');
    writeSync(fd, Buffer.alloc(64, 0xff), 0, 64, (root - 1) * pageSize + 8);
    closeSync(fd);

    const b = boot(data.path);
    kernel.clock.advance(0);
    const events = () => {
      const read = new Database(file, { readonly: true });
      try {
        return read
          .prepare("select payload from events where name = 'storage.integrity_failed'")
          .pluck()
          .all();
      } finally {
        read.close();
      }
    };
    await vi.waitFor(() => expect(events()).toHaveLength(1));
    expect(JSON.parse(events()[0] as string)).toMatchObject({ check: 'quick_check' });
    b.t.close();
    data.cleanup();
  });
});

describe('schema (L02 §2.3, §5.5)', () => {
  const schema = () => {
    const t = migratedTestDb();
    const rows = t.db.conn
      .prepare("select type, name, sql from sqlite_schema where name not like 'sqlite_%'")
      .all() as { type: string; name: string; sql: string | null }[];
    const info = (table: string) =>
      t.db.conn.prepare(`pragma table_info("${table}")`).all() as {
        name: string;
        type: string;
        pk: number;
      }[];
    return { t, rows, info };
  };

  it('L02 AC 19: every table is in the §2.3 index and no retired name is used', () => {
    const doc = readFileSync(join(process.cwd(), 'docs/spec/logic/L02-storage.md'), 'utf8');
    const index = doc.slice(doc.indexOf('### 2.3 Table index'), doc.indexOf('### 2.4 Projections'));
    const indexed = new Set(
      index
        .split('\n')
        .filter((l) => l.startsWith('| ') && !l.startsWith('| Table') && !l.startsWith('| ---'))
        .flatMap((l) => (l.split('|')[1] ?? '').split(',').map((n) => n.trim())),
    );
    const { t, rows } = schema();
    const fts = rows
      .filter((r) => r.type === 'table' && /using fts5/i.test(r.sql ?? ''))
      .map((r) => r.name);
    const shadow = (name: string) => fts.some((f) => name.startsWith(`${f}_`));
    const tables = rows.filter((r) => r.type === 'table' && !shadow(r.name)).map((r) => r.name);
    expect(tables.filter((n) => !indexed.has(n))).toEqual([]);
    const retired = [
      'locks',
      'budget_limits',
      'runtime_threads',
      'conversation_reads',
      'knowledge_jobs',
    ];
    expect(tables.filter((n) => retired.includes(n))).toEqual([]);
    t.close();
  });

  it('L02 AC 26: every FTS5 content_rowid is an INTEGER PRIMARY KEY of its source table', () => {
    const { t, rows, info } = schema();
    const fts = rows.filter((r) => r.type === 'table' && /using fts5/i.test(r.sql ?? ''));
    expect(fts.length).toBeGreaterThan(0);
    for (const table of fts) {
      const content = /content\s*=\s*'([^']+)'/i.exec(table.sql ?? '')?.[1];
      if (!content) continue;
      const rowid = /content_rowid\s*=\s*'([^']+)'/i.exec(table.sql ?? '')?.[1] ?? 'rowid';
      const pk = info(content).filter((c) => c.pk > 0);
      expect(pk, `${table.name} → ${content}.${rowid}`).toEqual([
        expect.objectContaining({ name: rowid, type: 'INTEGER' }),
      ]);
    }
    t.close();
  });
});

describe('retention (L02 §5.7)', () => {
  it('L02 AC 10: idempotency rows after 24 h, events after 90 days, audit after 365 days', () => {
    const t = migratedTestDb();
    const events = createEventStore({ db: t.db, clock: t.clock, ids: t.ids });
    const add = (audit: boolean) =>
      t.db.write((tx) => events.append(tx, { name: 'x.y', principal: 'system', audit }));
    const idem = t.db.conn.prepare(
      "insert into idempotency_keys values (?, 'local-desktop', 'p', 'h', '{}', ?)",
    );
    idem.run('old', t.clock.now());
    add(false);
    add(true);
    t.clock.advance(RETENTION.idempotencyMs + 1);
    idem.run('new', t.clock.now());
    expect(pruneKernelTables(t.db, t.clock.now())).toEqual({ idempotency: 1, events: 0 });
    t.clock.advance(RETENTION.eventsMs);
    expect(pruneKernelTables(t.db, t.clock.now()).events).toBe(1);
    t.clock.advance(RETENTION.auditMs);
    expect(pruneKernelTables(t.db, t.clock.now()).events).toBe(1);
    expect(t.db.conn.prepare('select count(*) from events').pluck().get()).toBe(0);
    t.close();
  });

  it('R4577: forgets a command on a host after 90 days and any other audit event after 365', () => {
    const t = migratedTestDb();
    const events = createEventStore({ db: t.db, clock: t.clock, ids: t.ids });
    for (const name of ['host.exec', 'host.archived'])
      t.db.write((tx) => events.append(tx, { name, principal: 'system', audit: true }));
    const left = () => t.db.conn.prepare('select name from events order by seq').pluck().all();
    t.clock.advance(RETENTION.hostExecMs);
    pruneKernelTables(t.db, t.clock.now());
    expect(left()).toEqual(['host.exec', 'host.archived']);
    t.clock.advance(1);
    pruneKernelTables(t.db, t.clock.now());
    expect(left()).toEqual(['host.archived']);
    t.close();
  });

  it('L18 §2.4: keeps every event the slowest durable consumer has not read', () => {
    const t = migratedTestDb();
    const events = createEventStore({ db: t.db, clock: t.clock, ids: t.ids });
    const cursors = createEventCursors(t);
    const add = () =>
      t.db.write((tx) => events.append(tx, { name: 'x.y', principal: 'system' }).seq);
    const read = add();
    const unread = add();
    t.db.write((tx) => {
      cursors.set(tx, 'fast', unread);
      cursors.set(tx, 'slow', read);
    });
    t.clock.advance(RETENTION.eventsMs + 1);
    expect(pruneKernelTables(t.db, t.clock.now()).events).toBe(1);
    expect(t.db.conn.prepare('select seq from events').pluck().all()).toEqual([unread]);
    t.db.write((tx) => cursors.set(tx, 'slow', unread));
    expect(pruneKernelTables(t.db, t.clock.now()).events).toBe(1);
    t.close();
  });
});

describe('backups (L02 §5.8)', () => {
  it('L02 AC 40: deleteBackup removes the file and the row after the confirm and writes storage.backup_deleted', async () => {
    const data = tempDir();
    const a = boot(data.path);
    const { value } = await a.client.storage.backup({});
    kernel.clock.advance(0);
    const frames: string[] = [];
    for await (const frame of await a.client.jobs.watch({ jobId: value.jobId })) {
      frames.push(frame.type === 'snapshot' ? frame.value.status : frame.type);
    }
    expect(frames.at(-2)).toBe('done');
    expect(frames.at(-1)).toBe('end');
    const { items } = await a.client.storage.listBackups({});
    const manual = items.find((b) => b.kind === 'manual');
    if (!manual) throw new Error('no manual backup');
    const files = () => {
      const dir = join(data.path, 'backups', 'manual');
      return existsSync(dir) ? statSync(dir).isDirectory() : false;
    };
    expect(files()).toBe(true);
    await a.client.storage.deleteBackup({ id: manual.id });
    expect(a.bridge.calls.map((c) => c.method)).toContain('os.confirm');
    const after = await a.client.storage.listBackups({});
    expect(after.items.find((b) => b.id === manual.id)).toBeUndefined();
    a.t.close();
    const conn = new Database(join(data.path, 'koda.db'), { readonly: true });
    const n = conn
      .prepare("select count(*) from events where name = 'storage.backup_deleted'")
      .pluck()
      .get();
    conn.close();
    expect(n).toBe(1);
    data.cleanup();
  });
});
