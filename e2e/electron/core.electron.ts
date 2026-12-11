import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

/**
 * M0 walking skeleton, end to end: the app boots, the renderer gets a port to the Core and shows
 * `system.info` in Settings → About; it still works after a renderer reload and after the Core
 * process is killed and restarted by the supervisor.
 */
let app: ElectronApplication;
let page: Page;
let dataDir: string;

interface SupervisorView {
  pid: number | undefined;
  coreEpoch: number;
  state: string;
}

async function supervisor(): Promise<SupervisorView> {
  return app.evaluate(() => {
    const s = (globalThis as { kodaSupervisor?: SupervisorView }).kodaSupervisor;
    if (!s) throw new Error('supervisor not exposed');
    return { pid: s.pid, coreEpoch: s.coreEpoch, state: s.state };
  });
}

/** Mounts Settings → About afresh, so it makes a new `system.info` call. */
async function openAbout(): Promise<void> {
  await page.evaluate(() => {
    window.location.hash = '#/settings/general';
  });
  await expect(page.getByTestId('core-info')).toHaveCount(0);
  await page.evaluate(() => {
    window.location.hash = '#/settings/about';
  });
}

test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'koda-e2e-'));
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'NODE_OPTIONS') env[key] = value;
  }
  env['KODA_DATA_DIR'] = dataDir;
  app = await electron.launch({
    args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), '.'],
    env,
  });
  page = await app.firstWindow();
});

test.afterAll(async () => {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('the renderer reaches the Core, survives a reload and a Core restart', async () => {
  const contract = (await import('../../src/contracts/version')).CONTRACT_VERSION;
  const info = page.getByTestId('core-info');

  await expect(page).toHaveURL(/^app:\/\/koda\//);
  await openAbout();
  await expect(info).toContainText(contract, { timeout: 15_000 });
  const first = await supervisor();
  expect(first).toMatchObject({ state: 'running', coreEpoch: 1 });

  // A renderer reload gets a new port from the same Core.
  await page.reload();
  await openAbout();
  await expect(info).toContainText(contract, { timeout: 15_000 });
  expect(await supervisor()).toMatchObject({ pid: first.pid, coreEpoch: 1 });

  // Kill the Core; the supervisor restarts it and hands the renderer a new port.
  process.kill(first.pid ?? -1, 'SIGKILL');
  await expect.poll(async () => (await supervisor()).coreEpoch, { timeout: 15_000 }).toBe(2);
  await expect.poll(async () => (await supervisor()).state, { timeout: 15_000 }).toBe('running');
  const second = await supervisor();
  expect(second.pid).not.toBe(first.pid);

  // The next call (a fresh mount of About) succeeds through the new port.
  await openAbout();
  await expect(info).toContainText(contract, { timeout: 15_000 });
});
