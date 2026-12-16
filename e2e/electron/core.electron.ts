import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launch, mainWindow, supervisor as supervisorOf, type SupervisorView } from './launch';

/**
 * M0 walking skeleton, end to end: the app boots, the renderer gets a port to the Core and shows
 * `system.info` in Settings → About; it still works after a renderer reload and after the Core
 * process is killed and restarted by the supervisor.
 */
let app: ElectronApplication;
let page: Page;
let dataDir: string;

const supervisor = (): Promise<SupervisorView> => supervisorOf(app);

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
  app = await launch(dataDir);
  // The renderer's window, once it has navigated (not merely the first window to open).
  page = await mainWindow(app);
});

test.afterAll(async () => {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('the renderer reaches the Core, survives a reload and a Core restart', async () => {
  const contract = (await import('../../src/contracts/version')).CONTRACT_VERSION;
  const info = page.getByTestId('core-info');

  await expect(page).toHaveURL(/^app:\/\/koda\//);
  // A fresh workspace is sent to onboarding once (L26 §9); open About after that redirect, or
  // the redirect can land on top of it.
  await expect(page).toHaveURL(/#\/welcome/, { timeout: 15_000 });
  await openAbout();
  await expect(info).toContainText(contract, { timeout: 15_000 });
  const first = await supervisor();
  expect(first).toMatchObject({ state: 'running', coreEpoch: 1 });

  // A renderer reload gets a new port from the same Core.
  await page.reload();
  await expect(page).toHaveURL(/#\/welcome/, { timeout: 15_000 });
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

test('L03 AC 19: the app checks microphone access but denies camera and location', async () => {
  const states = await page.evaluate(async () => {
    const microphone = await navigator.permissions.query({ name: 'microphone' });
    const camera = await navigator.permissions.query({ name: 'camera' });
    const location = await navigator.permissions.query({ name: 'geolocation' });
    return [microphone.state, camera.state, location.state];
  });
  expect(states).toEqual(['granted', 'denied', 'denied']);
});

test('L03 AC 13: the renderer and its session reject a direct remote image and local file access', async () => {
  const remote = 'https://example.com/x.png';
  const local = pathToFileURL(resolve('out/renderer/index.html')).href;
  const probe = await app.evaluateHandle(({ BrowserWindow }) => {
    const ui = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().startsWith('app://koda/'),
    )?.webContents.session;
    if (!ui) throw new Error('missing renderer session');
    // Even if the filter regresses, the request can only reach a local test response.
    let requests = 0;
    ui.protocol.handle('https', () => {
      requests++;
      return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>', {
        headers: { 'Content-Type': 'image/svg+xml' },
      });
    });
    return {
      async result(url: string) {
        try {
          const response = await ui.fetch(url);
          await response.body?.cancel();
          return response.status;
        } catch (error) {
          return error instanceof Error ? error.message : 'unknown';
        }
      },
      requests: () => requests,
      restore: () => ui.protocol.unhandle('https'),
    };
  });
  try {
    const loaded = await page.evaluate(
      (url) =>
        new Promise<boolean>((done) => {
          const image = new Image();
          image.onload = () => done(true);
          image.onerror = () => done(false);
          image.src = url;
        }),
      remote,
    );
    expect(loaded).toBe(false);
    // The page CSP can reject an image before it reaches the session. Probe that layer independently.
    const check = (url: string) => probe.evaluate((p, target) => p.result(target), url);
    expect(await check('app://koda/index.html')).toBe(200);
    const blocked = 'net::ERR_BLOCKED_BY_CLIENT';
    expect({
      remote: await check(remote),
      local: await check(local),
      requests: await probe.evaluate((p) => p.requests()),
    }).toEqual({ remote: blocked, local: blocked, requests: 0 });
  } finally {
    await probe.evaluate((p) => p.restore());
    await probe.dispose();
  }
});

test('L03 AC 18: a new link reaches the OS opener once and cannot navigate or open an Electron window', async () => {
  const before = page.url().split('#')[0];
  const probe = await app.evaluateHandle(({ BrowserWindow, shell }) => {
    const main = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().startsWith('app://koda/'),
    );
    if (!main) throw new Error('missing main window');
    const saved = shell.openExternal;
    const opened: string[] = [];
    let prevented: string | null = null;
    shell.openExternal = async (url) => {
      opened.push(url);
    };
    // Observe the installed handler first. Keep the test offline even if it loses the guard.
    const observe = (event: Electron.Event<Electron.WebContentsWillNavigateEventParams>) => {
      if (event.defaultPrevented) prevented = event.url;
      event.preventDefault();
    };
    main.webContents.on('will-navigate', observe);
    return {
      result: () => ({ opened, prevented, windows: BrowserWindow.getAllWindows().length }),
      restore() {
        main.webContents.off('will-navigate', observe);
        shell.openExternal = saved;
      },
    };
  });
  try {
    expect(await page.evaluate(() => window.open('https://x') === null)).toBe(true);
    await page.evaluate(() => window.location.assign('https://x'));
    await expect
      .poll(() => probe.evaluate((p) => p.result()))
      .toEqual({
        opened: ['https://x/'],
        prevented: 'https://x/',
        windows: 1,
      });
    expect(page.url().split('#')[0]).toBe(before);
  } finally {
    await probe.evaluate((p) => p.restore());
    await probe.dispose();
  }
});

test('L03 §5.8: a renderer reload keeps its origin, Core process and session data', async () => {
  await expect.poll(async () => (await supervisor()).state).toBe('running');
  const before = await supervisor();
  await page.evaluate(() => sessionStorage.setItem('reloadFixture', 'retained'));
  await Promise.all([
    page.waitForEvent('domcontentloaded', { timeout: 5_000 }),
    page.evaluate(() => location.reload()),
  ]);
  expect(await page.evaluate(() => sessionStorage.getItem('reloadFixture'))).toBe('retained');
  expect(await supervisor()).toEqual(before);
});
