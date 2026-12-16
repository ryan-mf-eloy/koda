import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { it, expect, beforeEach, afterEach } from 'vitest';
import { createEventStore, createKernelMeta } from '../db';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import { storageLayout } from './layout';
import { createBackups } from './backups';
import { createDiskMonitor } from './disk';
import { buildExportDb } from './export';
import { sealNext } from './seal';

let t: MigratedTestDb;
const marker = '/fixture/mcp-install/runtime/node';
beforeEach(() => {
  t = migratedTestDb();
  t.db.conn
    .prepare("INSERT INTO mcp_runtimes VALUES('node','22',?,printf('%064x',0),22,0,0,null)")
    .run(marker);
  t.db.conn.prepare("INSERT INTO mcp_runtime_failures VALUES('uv',printf('%064x',1),0)").run();
});
afterEach(() => t.close());

it('L02 AC 32: backup and export exclude runtime paths and pins without touching the live database', () => {
  const layout = storageLayout(t.dir);
  const backups = createBackups({
    ...t,
    layout,
    meta: createKernelMeta(t),
    events: createEventStore(t),
    disk: createDiskMonitor({ dataDir: t.dir, freeDiskBytes: () => undefined }),
    keepDaily: () => 1,
  });
  const dest = join(t.dir, 'out');
  mkdirSync(dest);
  for (const file of [
    backups.create('manual').path,
    backups.create('daily').path,
    buildExportDb(t.db, dest, []),
  ]) {
    expect(readFileSync(file).includes(marker)).toBe(false);
    const copy = new Database(file, { readonly: true });
    try {
      expect(copy.prepare('select count(*) from mcp_runtime_failures').pluck().get()).toBe(0);
      expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      copy.close();
    }
  }
  expect(t.db.conn.prepare('select path from mcp_runtimes').pluck().get()).toBe(marker);
});

it.each(['import', 'restore'] as const)(
  'L02 AC 22, L02 AC 34: %s seals older runtime installs out of the replacement',
  (source) => {
    const layout = storageLayout(t.dir);
    t.db.conn.prepare('vacuum into ?').run(layout.next);
    sealNext(layout, t, { source, instanceId: t.ids.ulid(), sanitizers: [] });
    const staged = new Database(layout.next, { readonly: true });
    try {
      expect(staged.prepare('select count(*) from mcp_runtimes').pluck().get()).toBe(0);
      expect(staged.prepare('select count(*) from mcp_runtime_failures').pluck().get()).toBe(0);
    } finally {
      staged.close();
    }
  },
);
