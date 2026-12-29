import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import { restoreSeal } from './restore';
import { deviceRig, peerOf } from './testing';

let t: MigratedTestDb;
beforeEach(() => {
  t = migratedTestDb();
});
afterEach(() => t.close());

async function scene() {
  const { devices, pair, start } = deviceRig(t);
  const kept = pair(peerOf(1)).id;
  const removed = pair(peerOf(2)).id;
  const lost = pair(peerOf(3)).id;
  start();
  const file = join(t.dir, 'backup.db');
  await t.db.conn.backup(file);
  devices.revoke(removed, 'local-desktop');
  t.db.write(({ conn }) => conn.prepare('delete from remote_devices where id = ?').run(lost));
  const next = new Database(file);
  const states = () =>
    Object.fromEntries(
      next.prepare<[], [string, string]>('select id, state from remote_devices').raw().all(),
    );
  return { kept, removed, lost, next, states };
}
const deps = { now: 5_000, eventId: () => t.ids.next('evt') };

it('revokes what was removed after the backup, and counts it before', async () => {
  const { kept, removed, lost, next, states } = await scene();
  expect(restoreSeal.countRestore(t.db.conn, next)).toBe(2);
  expect(states()[removed]).toBe('active');
  expect(restoreSeal.sealRestore(t.db.conn, next, deps)).toEqual({ revoked: 2 });
  expect(states()).toEqual({ [kept]: 'active', [removed]: 'revoked', [lost]: 'revoked' });
  expect(next.prepare('select count(*) from remote_pairings').pluck().get()).toBe(0);
  const told = next
    .prepare("select payload from events where name = 'remote.device_revoked'")
    .pluck()
    .all();
  expect(told.map((text) => JSON.parse(String(text)) as unknown)).toEqual(
    expect.arrayContaining([removed, lost].map((deviceId) => ({ deviceId, reason: 'restore' }))),
  );
  next.close();
});

it('revokes every device when the current database cannot be read', async () => {
  const { next, states } = await scene();
  const broken = new Database(':memory:');
  broken.close();
  expect(restoreSeal.countRestore(broken, next)).toBe(3);
  expect(restoreSeal.sealRestore(null, next, deps)).toEqual({ revoked: 3 });
  expect(new Set(Object.values(states()))).toEqual(new Set(['revoked']));
  next.close();
});

it('has nothing to do in a backup from before remote access', () => {
  const old = new Database(':memory:');
  expect(restoreSeal.sealRestore(t.db.conn, old, deps)).toEqual({ revoked: 0 });
  expect(restoreSeal.countRestore(null, old)).toBe(0);
  old.close();
});
