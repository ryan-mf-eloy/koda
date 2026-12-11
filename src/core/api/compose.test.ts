import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../db';
import { SCHEMA_HEAD } from '../db/testing';
import { tempDir, testKernel } from '../kernel/testing';
import { openCore } from './compose';
import { fakeOsUser, openTestCore } from './testing';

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

  it('names the pre-migrate backup with the app version from the Core config (L02 §5.4)', () => {
    const dir = tempDir();
    openTestCore({ appVersion: '1.2.3' }, dir.path).core.close();
    const extra = {
      id: '20270101000000_test_extra',
      sql: 'CREATE TABLE extra (id TEXT PRIMARY KEY NOT NULL) STRICT;',
    };
    const core = openCore(
      {
        flavour: 'headless',
        dataDir: dir.path,
        coreEpoch: 1,
        appVersion: '1.2.4',
        safeMode: false,
        logLevel: 'debug',
      },
      {
        ...testKernel(),
        runtime: { platform: 'linux', node: '22.0.0' },
        freeDiskBytes: () => undefined,
        osUser: fakeOsUser(),
        migrations: [...MIGRATIONS, extra],
      },
    );
    core.close();
    const backups = readdirSync(join(dir.path, 'backups', 'pre-migrate'));
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(new RegExp(`_${SCHEMA_HEAD}_1\\.2\\.4\\.db$`));
    dir.cleanup();
  });
});
