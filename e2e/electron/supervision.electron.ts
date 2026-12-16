import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test } from '@playwright/test';
import type { BrowserWindow } from 'electron';
import { desktopArgs, launch, mainWindow, supervisor } from './launch';

/**
 * L01 §4.1 and §5.5 against the real app: five Core crashes within 120 s restart it in safe mode,
 * and quitting drains the Core so the data dir records a clean shutdown and the lock is released.
 */
function lastShutdown(dataDir: string): string | undefined {
  const db = new Database(join(dataDir, 'koda.db'), { readonly: true });
  try {
    const value = db
      .prepare("select value from kernel_meta where key = 'boot.lastShutdown'")
      .pluck()
      .get();
    return typeof value === 'string' ? value : undefined;
  } finally {
    db.close();
  }
}

let dataDir: string;
test.beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'koda-e2e-'));
});
test.afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

test('L01 AC 1: launching a second desktop focuses the first window and exits within one second', async () => {
  const profile = join(dataDir, 'desktop-profile');
  const home = { HOME: dataDir, USERPROFILE: dataDir, XDG_CONFIG_HOME: dataDir, APPDATA: dataDir };
  const app = await launch(dataDir, home, profile);
  try {
    const window = await app.browserWindow(await mainWindow(app));
    await expect.poll(async () => (await supervisor(app)).state).toBe('running');
    const before = await supervisor(app);
    const state = () =>
      window.evaluate((w: BrowserWindow) => ({
        visible: w.isVisible(),
        focused: w.isFocused(),
      }));
    await expect.poll(state).toMatchObject({ visible: true });
    await window.evaluate((w: BrowserWindow) => w.hide());
    await expect.poll(state).toEqual({ visible: false, focused: false });

    const start = performance.now();
    const second = spawn(app.process().spawnfile, desktopArgs(profile), {
      env: {
        ...home,
        KODA_DATA_DIR: dataDir,
        DISPLAY: process.env['DISPLAY'],
        PATH: process.env['PATH'],
        SystemRoot: process.env['SystemRoot'],
      },
      stdio: 'ignore',
      timeout: 1_000,
      killSignal: 'SIGKILL',
    });
    const [exitCode, signal] = await once(second, 'exit');
    const elapsed = performance.now() - start;
    expect({ exitCode, signal }).toEqual({ exitCode: 0, signal: null });
    expect(elapsed).toBeLessThanOrEqual(1_000);
    await expect.poll(state).toEqual({ visible: true, focused: true });
    expect(await supervisor(app)).toEqual(before);
    expect(app.windows()).toHaveLength(1);
  } finally {
    await app.close();
  }
});

test('L01 AC 5: five Core crashes within 120 s restart it in safe mode', async () => {
  test.setTimeout(120_000);
  const app = await launch(dataDir);
  try {
    await app.firstWindow();
    for (let crash = 1; crash <= 5; crash++) {
      await expect
        .poll(async () => (await supervisor(app)).state, { timeout: 30_000 })
        .toMatch(/^(running|safe-running)$/);
      const { pid } = await supervisor(app);
      process.kill(pid ?? -1, 'SIGKILL');
      await expect
        .poll(async () => (await supervisor(app)).coreEpoch, { timeout: 30_000 })
        .toBe(crash + 1);
    }
    await expect
      .poll(async () => (await supervisor(app)).state, { timeout: 30_000 })
      .toBe('safe-running');
  } finally {
    await app.close();
  }
});

test('quitting drains the Core: a clean shutdown is recorded and the lock released', async () => {
  const app = await launch(dataDir);
  await app.firstWindow();
  await expect.poll(async () => (await supervisor(app)).state, { timeout: 30_000 }).toBe('running');
  expect(existsSync(join(dataDir, 'koda.lock.json'))).toBe(true);
  await app.close();
  expect(existsSync(join(dataDir, 'koda.lock.json'))).toBe(false);
  expect(lastShutdown(dataDir)).toContain('clean');
});
