import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { migratedTestDb, type MigratedTestDb } from '../db/testing';
import { createCrowd } from './crowd';
import { LIMITS, createLimits } from './limits';

let t: MigratedTestDb;
beforeEach(() => {
  t = migratedTestDb();
});
afterEach(() => t.close());
const MINUTE = 60_000;

describe('L24 §5.7: limits', () => {
  it('blocks a source at its tenth bad handshake for 15 minutes, also after a restart', () => {
    const limits = createLimits(t);
    for (let i = 0; i < 9; i += 1) limits.handshakeFailed('10.0.0.1');
    expect(limits.blocked('10.0.0.1')).toBe(false);
    limits.handshakeFailed('10.0.0.1');
    expect(limits.blocked('10.0.0.1')).toBe(true);
    expect(limits.blocked('10.0.0.2')).toBe(false);
    expect(createLimits(t).blocked('10.0.0.1')).toBe(true);
    t.clock.advance(15 * MINUTE);
    expect(limits.blocked('10.0.0.1')).toBe(false);
  });

  it('forgets a failure after ten minutes and never blocks nobody', () => {
    const limits = createLimits(t);
    for (let i = 0; i < 9; i += 1) limits.handshakeFailed('10.0.0.1');
    t.clock.advance(10 * MINUTE);
    limits.handshakeFailed('10.0.0.1');
    expect(limits.blocked('10.0.0.1')).toBe(false);
    const told = Array.from({ length: 30 }, () => limits.handshakeFailed(null));
    expect(limits.blocked(null)).toBe(false);
    expect(told.filter(Boolean)).toHaveLength(9);
  });

  it('keeps a bounded list of sources and of blocks', () => {
    const limits = createLimits(t);
    for (let i = 0; i < LIMITS.sources + 50; i += 1) limits.handshakeFailed(`s${i.toString()}`);
    expect(limits.remembered).toBe(LIMITS.sources);
    t.db.write(({ conn }) => {
      const insert = conn.prepare(
        "insert into remote_blocks values ('src:' || ?, ?, 'handshake_failures')",
      );
      for (let i = 0; i < 1_100; i += 1) insert.run(`b${i.toString()}`, t.clock.now() + 1_000 + i);
    });
    for (let i = 0; i < 10; i += 1) limits.handshakeFailed('10.0.0.1');
    const count = t.db.conn.prepare('select count(*) from remote_blocks').pluck().get();
    expect(count).toBe(LIMITS.sources);
    expect(limits.blocked('10.0.0.1')).toBe(true);
  });

  it('lets one source claim five times in a minute', () => {
    const limits = createLimits(t);
    const tries = Array.from({ length: 7 }, () => limits.mayClaim('10.0.0.1'));
    expect(tries).toEqual([true, true, true, true, true, false, false]);
    expect(limits.mayClaim('10.0.0.2')).toBe(true);
    expect(Array.from({ length: 9 }, () => limits.mayClaim(null)).every(Boolean)).toBe(true);
    t.clock.advance(MINUTE);
    expect(limits.mayClaim('10.0.0.1')).toBe(true);
  });
});

describe('the crowd of strangers', () => {
  it('pushes out the oldest of the source with the most places and never the new one', () => {
    const crowd = createCrowd(3);
    const drops = { a1: vi.fn(), a2: vi.fn(), b: vi.fn(), c: vi.fn() };
    const leaveB = crowd.enter('b', drops.b);
    crowd.enter('a', drops.a1);
    crowd.enter('a', drops.a2);
    crowd.enter('c', drops.c);
    expect(drops.a1).toHaveBeenCalledOnce();
    expect(drops.b).not.toHaveBeenCalled();
    leaveB();
    expect(crowd.size).toBe(2);
    crowd.enter(null, () => undefined);
    expect(drops.a2).not.toHaveBeenCalled();
    expect(crowd.size).toBe(3);
  });
});
