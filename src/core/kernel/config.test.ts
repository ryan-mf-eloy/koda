import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadCoreConfig } from './config';
import { dataDirLayout, defaultHeadlessDataDir } from './paths';

const linux = { platform: 'linux' as const, home: '/home/u', env: {} };

describe('core config', () => {
  it('uses --data-dir, then KODA_DATA_DIR, then the headless default', () => {
    expect(
      loadCoreConfig(['--data-dir', '/a'], { ...linux, env: { KODA_DATA_DIR: '/b' } }).dataDir,
    ).toBe('/a');
    expect(loadCoreConfig([], { ...linux, env: { KODA_DATA_DIR: '/b' } }).dataDir).toBe('/b');
    expect(loadCoreConfig([], linux)).toMatchObject({
      flavour: 'headless',
      dataDir: join('/home/u', '.local', 'share', 'koda-core'),
      coreEpoch: 0,
      safeMode: false,
      logLevel: 'info',
    });
  });

  it('parses the desktop arguments main passes', () => {
    const config = loadCoreConfig(
      ['--flavour', 'desktop', '--data-dir', '/d', '--core-epoch', '3', '--app-version', '1.2.3'],
      linux,
    );
    expect(config).toMatchObject({ flavour: 'desktop', coreEpoch: 3, appVersion: '1.2.3' });
  });

  it('rejects bad input with core.invalid_config', () => {
    expect(() => loadCoreConfig(['--bogus'], linux)).toThrow(
      expect.objectContaining({ code: 'core.invalid_config' }),
    );
    expect(() => loadCoreConfig(['--core-epoch', '-1'], linux)).toThrow(
      expect.objectContaining({ code: 'core.invalid_config' }),
    );
    expect(() => loadCoreConfig(['--flavour', 'desktop'], linux)).toThrow(
      expect.objectContaining({ code: 'core.invalid_config' }),
    );
  });
});

describe('paths', () => {
  it('follows the per-OS headless defaults (L02 §5.1)', () => {
    expect(defaultHeadlessDataDir({ platform: 'darwin', home: '/Users/u', env: {} })).toBe(
      join('/Users/u', 'Library', 'Application Support', 'koda-core'),
    );
    expect(defaultHeadlessDataDir({ ...linux, env: { XDG_DATA_HOME: '/x' } })).toBe(
      join('/x', 'koda-core'),
    );
    expect(dataDirLayout('/d').db).toBe(join('/d', 'koda.db'));
  });
});
