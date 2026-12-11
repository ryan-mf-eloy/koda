import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSettingsRepository } from './settings';
import { migratedTestDb } from './testing';

let t: ReturnType<typeof migratedTestDb>;
beforeEach(() => {
  t = migratedTestDb();
});
afterEach(() => t.close());

describe('settings repository', () => {
  it('stores JSON values and records a settings change in the same transaction', () => {
    const settings = createSettingsRepository(t);
    expect(settings.get('confirmClose')).toBeUndefined();
    expect(settings.set('confirmClose', false, 'local-desktop')).toEqual({
      value: false,
      changeSeq: 1,
    });
    expect(settings.set('backup.keep', 7, 'system')).toEqual({ value: 7, changeSeq: 2 });
    expect(settings.get('confirmClose')).toBe(false);
    expect(settings.all()).toEqual({ 'backup.keep': 7, confirmClose: false });
    const read = t.feed.read(0);
    expect(read.type === 'items' && read.items).toEqual([
      { seq: 1, topic: 'settings', entityId: 'confirmClose', op: 'upsert' },
      { seq: 2, topic: 'settings', entityId: 'backup.keep', op: 'upsert' },
    ]);
    const row = t.db.conn
      .prepare("select updated_by from settings where key = 'backup.keep'")
      .get();
    expect(row).toEqual({ updated_by: 'system' });
  });

  it('rejects malformed keys', () => {
    expect(() => createSettingsRepository(t).set('bad key', 1, 'system')).toThrow(
      expect.objectContaining({ code: 'core.internal' }),
    );
  });
});
