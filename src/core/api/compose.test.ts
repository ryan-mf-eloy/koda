import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../kernel/testing';
import { openTestCore } from './testing';

describe('openCore', () => {
  it('refuses a second Core on the same data dir and writes nothing (L01 §10.2)', () => {
    const first = openTestCore();
    const boots = first.core.settings.all();
    expect(() => openTestCore({}, first.dataDir)).toThrow(
      expect.objectContaining({ code: 'core.datadir_locked' }),
    );
    expect(first.core.settings.all()).toEqual(boots);
    first.close();
  });

  it('keeps the instance id across restarts and records clean shutdowns', () => {
    const dir = tempDir();
    const a = openTestCore({}, dir.path);
    const id = a.core.hello('local-desktop').instanceId;
    a.core.close();
    const b = openTestCore({}, dir.path);
    expect(b.core.hello('local-desktop').instanceId).toBe(id);
    expect(b.sink.records.some((r) => r.msg === 'previous shutdown was not clean')).toBe(false);
    b.core.close();
    dir.cleanup();
  });

  it('notices a previous unclean shutdown', () => {
    const dir = tempDir();
    openTestCore({}, dir.path).core.close();
    // Simulate a crash: the last boot never reached the clean-shutdown path.
    const raw = new Database(join(dir.path, 'koda.db'));
    raw
      .prepare("update kernel_meta set value = '\"running\"' where key = 'boot.lastShutdown'")
      .run();
    raw.close();
    const b = openTestCore({}, dir.path);
    expect(b.sink.records.some((r) => r.msg === 'previous shutdown was not clean')).toBe(true);
    b.core.close();
    dir.cleanup();
  });
});
