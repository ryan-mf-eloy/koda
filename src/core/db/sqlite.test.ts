import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    expect(p('busy_timeout')).toBe(2_000);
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

  it('runs the before-commit hook inside the transaction, so a throw there rolls it back', () => {
    const count = () => t.db.conn.prepare('select count(*) from settings').pluck().get();
    const seen: boolean[] = [];
    t.db.setBeforeCommit((tx) => seen.push(tx.conn.inTransaction));
    t.db.write((tx) => {
      tx.conn.prepare("insert into settings values ('a', '1', 0, 'system')").run();
    });
    expect(seen).toEqual([true]);
    t.db.setBeforeCommit(() => {
      throw new Error('veto');
    });
    expect(() =>
      t.db.write((tx) => {
        tx.conn.prepare("insert into settings values ('b', '1', 0, 'system')").run();
      }),
    ).toThrow();
    expect(count()).toBe(1);
    t.db.setBeforeCommit(undefined);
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

  it('runs whenIdle hooks once the write ends, committed or rolled back, or at once when idle', () => {
    const calls: string[] = [];
    t.db.whenIdle(() => calls.push('idle'));
    t.db.write((tx) => {
      t.db.whenIdle(() => calls.push('after commit'));
      tx.afterCommit(() => calls.push('commit hook'));
      calls.push('in tx');
    });
    expect(() =>
      t.db.write(() => {
        t.db.whenIdle(() => t.db.write(() => calls.push('wrote after rollback')));
        throw new Error('x');
      }),
    ).toThrow('x');
    expect(calls).toEqual(['idle', 'in tx', 'commit hook', 'after commit', 'wrote after rollback']);
  });
});

/** Holds `BEGIN IMMEDIATE` on `file` from another thread (a foreign connection) for `ms`. */
function holdWriteLock(file: string, ms: number): Promise<{ worker: Worker; done: Promise<void> }> {
  const source = `
    const { workerData, parentPort } = require('node:worker_threads');
    const Database = require(workerData.driver);
    const conn = new Database(workerData.file);
    conn.exec('BEGIN IMMEDIATE');
    parentPort.postMessage('locked');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workerData.ms);
    conn.exec('COMMIT');
    conn.close();
    parentPort.postMessage('released');
  `;
  const worker = new Worker(source, {
    eval: true,
    workerData: { file, ms, driver: createRequire(import.meta.url).resolve('better-sqlite3') },
  });
  const done = new Promise<void>((resolve) =>
    worker.on('message', (m) => m === 'released' && resolve()),
  );
  return new Promise((resolve) =>
    worker.on('message', (m) => m === 'locked' && resolve({ worker, done })),
  );
}

describe('durability and contention (L02 §5.2, §5.3)', () => {
  it('L02 AC 23: writeDurable runs its transaction only with synchronous=FULL', () => {
    const spy = vi.spyOn(t.db.conn, 'pragma');
    t.db.writeDurable(({ conn }) =>
      conn.prepare("insert into kernel_meta values ('d', '1', 0)").run(),
    );
    expect(spy.mock.calls.map((c) => c[0])).toEqual(['synchronous = FULL', 'synchronous = NORMAL']);
    spy.mockClear();
    t.db.write(({ conn }) => conn.prepare("insert into kernel_meta values ('e', '1', 0)").run());
    expect(spy).not.toHaveBeenCalled();
    expect(t.db.conn.pragma('synchronous', { simple: true })).toBe(1);
  });

  it('writeBatches commits every row in batches and yields between them', async () => {
    const rows = Array.from({ length: 1_200 }, (_, i) => i);
    const n = await t.db.writeBatches(
      rows,
      ({ conn }, i) => conn.prepare('insert into kernel_meta values (?, ?, 0)').run(`k${i}`, '1'),
      { size: 500 },
    );
    expect(n).toBe(1_200);
    expect(t.db.conn.prepare('select count(*) from kernel_meta').pluck().get()).toBe(1_200);
  });

  it('L02 AC 24: a foreign write lock held 1 s delays a command, which then succeeds', async () => {
    const { done } = await holdWriteLock(t.file, 1_000);
    t.db.write(({ conn }) => conn.prepare("insert into kernel_meta values ('w', '1', 0)").run());
    await done;
    expect(
      t.db.conn.prepare("select count(*) from kernel_meta where key = 'w'").pluck().get(),
    ).toBe(1);
  }, 10_000);

  it('L02 AC 24: a foreign write lock held 3 s fails the command with db.busy', async () => {
    const { done } = await holdWriteLock(t.file, 3_000);
    expect(() =>
      t.db.write(({ conn }) => conn.prepare("insert into kernel_meta values ('x', '1', 0)").run()),
    ).toThrow(expect.objectContaining({ code: 'db.busy' }));
    await done;
  }, 10_000);
});
