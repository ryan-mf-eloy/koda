import { statSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migratedTestDb } from './testing';

let t: ReturnType<typeof migratedTestDb>;
beforeEach(() => {
  t = migratedTestDb();
});
afterEach(() => t.close());

describe('writer connection', () => {
  it('applies the L02 §5.2 pragmas', () => {
    const p = (name: string) => t.db.conn.pragma(name, { simple: true });
    expect(p('journal_mode')).toBe('wal');
    expect(p('synchronous')).toBe(1);
    expect(p('foreign_keys')).toBe(1);
    expect(p('busy_timeout')).toBe(0);
    expect(p('temp_store')).toBe(2);
    expect(p('cache_size')).toBe(-65536);
    expect(p('trusted_schema')).toBe(0);
  });

  it.skipIf(process.platform === 'win32')('creates the database file with mode 0600', () => {
    expect(statSync(t.file).mode & 0o777).toBe(0o600);
  });

  it('commits, rolls back on throw, refuses async callbacks and nesting', async () => {
    t.db.write(({ conn }) => conn.prepare("insert into kernel_meta values ('a', '1', 0)").run());
    expect(() =>
      t.db.write(({ conn }) => {
        conn.prepare("insert into kernel_meta values ('b', '1', 0)").run();
        throw new Error('no');
      }),
    ).toThrow('no');
    expect(() => t.db.write(async () => 1)).toThrow(
      expect.objectContaining({ code: 'core.internal' }),
    );
    expect(() => t.db.write(() => t.db.write(() => 1))).toThrow(/nested/);
    expect(t.db.conn.prepare('select key from kernel_meta').pluck().all()).toEqual(['a']);
  });

  it('runs afterCommit hooks only on commit', () => {
    const calls: string[] = [];
    t.db.write((tx) => tx.afterCommit(() => calls.push('committed')));
    expect(() =>
      t.db.write((tx) => {
        tx.afterCommit(() => calls.push('rolled back'));
        throw new Error('x');
      }),
    ).toThrow();
    expect(calls).toEqual(['committed']);
  });
});
