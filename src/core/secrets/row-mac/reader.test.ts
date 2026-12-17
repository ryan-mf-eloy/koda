import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../../db/testing';
import type { Secrets } from '../create-secrets';
import { P, boot, insertAgent, seedBootFacts, setUp, signedWrite, unlock } from './test-harness';

let t: MigratedTestDb;
let s: Secrets;
const table = 'tool_definitions';
const row = { name: 'read_file', classes: '["read"]', classes_override: null, enabled: 1 };

beforeEach(async () => {
  t = migratedTestDb();
  seedBootFacts(t.db);
  s = await boot(t);
  await setUp(s);
  await signedWrite(s, t.db, table, row, (conn, mac) => {
    conn
      .prepare(
        `insert into tool_definitions (name, origin, group_key, description, input_schema,
      classes, timeout_ms, timeout_max_ms, enabled, definition_hash, token_estimate, updated_at, mac)
      values (?, 'native', 'files', 'd', '{}', ?, 1000, 1000, 1, ?, 1, 0, ?)`,
      )
      .run(row.name, row.classes, 'a'.repeat(64), mac);
  });
});

afterEach(() => {
  s.close();
  t.close();
});

const read = () => s.rowMac.reader.effective(table, row);

it('L15 §8 bounds statement preparation for 500 signed permission reads', () => {
  const prepare = vi.spyOn(t.db.conn, 'prepare');
  try {
    for (let i = 0; i < 500; i++) expect(read()).toEqual(row);
    expect(prepare.mock.calls.length).toBeLessThanOrEqual(2);
  } finally {
    prepare.mockRestore();
  }
});

it('L03 §5.14 sees pending restrictions, rollback and a second writer on a warm reader', async () => {
  expect(read()).toEqual(row);
  expect(() =>
    t.db.write((tx) => {
      s.rowMac.narrow(tx, table, row.name, 'enabled', 0, P);
      expect(read()?.enabled).toBe(0);
      throw new Error('rollback');
    }),
  ).toThrow('rollback');
  expect(read()).toEqual(row);
  const peer = new Database(t.file);
  try {
    peer.exec('create index test_overlay_col on guardrail_narrowings(col)');
    peer
      .prepare(
        `insert into guardrail_narrowings (tbl,row_key,col,value,at,by)
      values (?,?,'enabled','0',0,?)`,
      )
      .run(table, row.name, P);
    expect(read()?.enabled).toBe(0);
  } finally {
    peer.close();
  }
  s.close();
  s = await boot(t);
  expect(read()?.enabled).toBe(0);
  await unlock(s);
  expect(read()?.enabled).toBe(0);
  t.db.write((tx) => s.rowMac.revoke(tx, table, row.name, P));
  expect(read()).toBeNull();
});

it('L03 §5.14 detects a changed signature even when the covered values are identical', async () => {
  expect(read()).toEqual(row);
  expect(s.rowMac.reader.capAtAsk()).toBe(false);
  t.db.conn.prepare("update tool_definitions set mac='unsigned' where name=?").run(row.name);
  read();
  expect(s.rowMac.reader.capAtAsk()).toBe(true);
  await s.rowMac.load();
  expect(s.rowMac.integrity.view().resets).toContainEqual(
    expect.objectContaining({ table, id: row.name }),
  );
});

it('L03 AC 42 keeps a locked agent at ask despite a wider overlay on a warm lookup', async () => {
  insertAgent(t.db, 'agt_live');
  await s.rowMac.load();
  s.close();
  s = await boot(t);
  const agent = { id: 'agt_live', perm_mode: 'ask' };
  const mode = () => s.rowMac.reader.effective('agents', agent)?.perm_mode;
  expect(mode()).toBe('ask');
  t.db.write((tx) => {
    s.rowMac.narrow(tx, 'agents', agent.id, 'perm_mode', 'full-access', P);
    s.rowMac.narrow(tx, 'agents', 'agt_other', 'perm_mode', 'plan', P);
  });
  expect(mode()).toBe('ask');
  await unlock(s);
  expect(t.db.conn.prepare('select perm_mode from agents where id=?').pluck().get(agent.id)).toBe(
    'ask',
  );
});
