import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';

/**
 * L01 §4.1 and §5.5 against the real app: five Core crashes within 120 s restart it in safe mode,
 * and quitting drains the Core so the data dir records a clean shutdown and the lock is released.
 */
interface SupervisorView {
  pid: number | undefined;
  coreEpoch: number;
  state: string;
}

function launch(dataDir: string): Promise<ElectronApplication> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'NODE_OPTIONS') env[key] = value;
  }
  env['KODA_DATA_DIR'] = dataDir;
  return electron.launch({
    args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '.'],
    env,
  });
}

function supervisor(app: ElectronApplication): Promise<SupervisorView> {
  return app.evaluate(() => {
    const s = (globalThis as { kodaSupervisor?: SupervisorView }).kodaSupervisor;
    if (!s) throw new Error('supervisor not exposed');
    return { pid: s.pid, coreEpoch: s.coreEpoch, state: s.state };
  });
}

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
