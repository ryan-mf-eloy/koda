import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import type { KodaClient } from '@koda/contracts/rpc';
import { test, type DesktopScenario } from './desktop';
import { mainWindow, rpc } from './launch';
import {
  fetchAllowed,
  probeIsolation,
  probeRedirect,
  proxyForApp,
  startFrameNetwork,
} from './frame-network';

interface TestSurface {
  kodaFrameTest: {
    frameUrl: KodaClient['artifacts']['frameUrl'];
    register: KodaClient['frames']['register'];
    fromPaths: KodaClient['uploads']['fromPaths'];
  };
}

async function setup(desktop: DesktopScenario, args: string[] = []) {
  const app = await desktop.launch({ args });
  const page = await mainWindow(app);
  await rpc(app, 'vault.setup', { method: 'passphrase', passphrase: desktop.passphrase });
  await page.waitForFunction(() => !!(globalThis as unknown as TestSurface).kodaFrameTest);
  return { app, page };
}

async function trackPage(app: ElectronApplication, desktop: DesktopScenario) {
  const team = await rpc<{ value: { id: string; storage: { outputDir: string } }[] }>(
    app,
    'onboarding.createTeam',
    {
      idempotencyKey: '01JM0CK00000000000000E2E01',
      starters: [{ id: 'lead', name: 'Frame', role: 'Helper' }],
    },
  );
  const lead = team.value[0];
  if (!lead) throw new Error('Missing starter');
  const dir = lead.storage.outputDir;
  expect(dir.startsWith(desktop.homeDir + sep)).toBe(true);
  await mkdir(dir, { recursive: true });
  expect((await realpath(dir)).startsWith(desktop.homeDir + sep)).toBe(true);
  const entry = 'frame example.html';
  await writeFile(join(dir, 'widget.css'), '#ready{color:rgb(17, 34, 51)}');
  await writeFile(
    join(dir, 'widget.js'),
    'document.getElementById("ready").textContent="Snapshot"',
  );
  const markup =
    '<!doctype html><link rel="dns-prefetch" href="//dns.frames.test"><link rel="preconnect" href="https://preconnect.frames.test"><link href="widget.css" rel="stylesheet"><p id="ready">Initial</p><script src="widget.js"></script>';
  await writeFile(join(dir, entry), markup);
  const { value } = await rpc<{ value: { id: string } }>(app, 'artifacts.track', {
    agentId: lead.id,
    path: entry,
  });
  return { id: value.id, dir };
}

async function assertFrameSession(app: ElectronApplication) {
  const state = await app.evaluate(async ({ BrowserWindow, session }) => {
    const wc = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().startsWith('app://koda/'),
    )?.webContents;
    if (!wc) throw new Error('Missing application window');
    const domains = ['https://blocked.frames.test', 'https://api.vendor.test.other'];
    if (process.platform === 'linux')
      domains.push('https://api.vendor.test:444', 'https://127.0.0.1', 'http://api.vendor.test');
    const denied = await Promise.all(domains.map((host) => wc.session.resolveProxy(host)));
    return {
      same: wc.session === session.defaultSession,
      child: wc.mainFrame.frames.some((f) => f.url.startsWith('koda-frame:')),
      workers: Object.keys(wc.session.serviceWorkers.getAllRunning()).length,
      restricted: denied.every((proxy) => proxy === 'PROXY 127.0.0.1:9'),
    };
  });
  expect(state).toEqual({ same: true, child: true, workers: 0, restricted: true });
}

async function mount(page: Page, id: string, url: string) {
  await page.evaluate(
    ({ id, url }) => {
      const child = document.createElement('iframe');
      child.id = id;
      child.setAttribute('sandbox', 'allow-scripts');
      child.referrerPolicy = 'no-referrer';
      child.allow = '';
      child.src = url;
      document.body.appendChild(child);
    },
    { id, url },
  );
}

async function loaded(page: Page, id: string, expected: string) {
  await expect(page.frameLocator('#' + id).locator('#ready')).toHaveText(expected);
  const child = await page.locator('#' + id).elementHandle();
  const frame = await child.contentFrame();
  if (!frame) throw new Error('No child frame');
  return frame;
}

test('L03 AC 15, L03 AC 55, L14 AC 14, L14 AC 35: desktop page and MCP traffic stay isolated through navigation and removal', async ({
  desktop,
}) => {
  const network = await startFrameNetwork();
  try {
    const { app, page } = await setup(desktop, network.args);
    await network.pin(app);
    const { id, dir } = await trackPage(app, desktop);
    const foreign = await rpc<{ url: string }>(app, 'artifacts.frameUrl', { id });
    await mount(page, 'foreign', foreign.url);
    const urls = await page.evaluate(async (id) => {
      const client = (globalThis as unknown as TestSurface).kodaFrameTest;
      const artifact = await client.frameUrl({ id });
      const widget = await client.register({
        kind: 'mcp-app',
        mcpResource: 'ui://koda-frames-test',
      });
      return { artifact: artifact.url, widget: widget.value.url };
    }, id);
    await writeFile(
      join(dir, 'widget.js'),
      'document.getElementById("ready").textContent="Changed"',
    );
    expect(await proxyForApp(app)).toBe('PROXY 127.0.0.1:9');
    await mount(page, 'page', urls.artifact);
    const artifact = await loaded(page, 'page', 'Snapshot');
    expect(await page.frameLocator('#foreign').locator('#ready').count()).toBe(0);
    await expect(artifact.locator('#ready')).toHaveCSS('color', 'rgb(17, 34, 51)');
    await mount(page, 'widget', urls.widget);
    const widget = await loaded(page, 'widget', 'Widget');
    expect(await proxyForApp(app)).toBe('DIRECT');
    await assertFrameSession(app);
    await network.checkpoint?.('documents');
    await probeRedirect(widget);
    expect(await fetchAllowed(widget, 'https://api.vendor.test/allowed')).toBe(true);
    await network.checkpoint?.('requests');
    const approvedConnections = network.connections();
    expect(approvedConnections).toBeGreaterThan(0);
    await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows().find((w) =>
        w.webContents.getURL().startsWith('app://koda/'),
      )?.webContents;
      if (!contents) throw new Error('Missing application target');
      const trace = globalThis as { blockedFrameNavigations?: number };
      trace.blockedFrameNavigations = 0;
      contents.on('will-frame-navigate', (event) => {
        if (!event.isMainFrame && event.defaultPrevented && event.url.includes('d'.repeat(32)))
          trace.blockedFrameNavigations = (trace.blockedFrameNavigations ?? 0) + 1;
      });
    });
    for (const frame of [artifact, widget]) {
      await probeIsolation(frame, network.port);
      for (const url of [
        'https://blocked.frames.test/blocked',
        'https://127.0.0.1:' + network.tls + '/literal',
        'https://api.vendor.test:444/port',
      ]) {
        expect(await fetchAllowed(frame, url)).toBe(false);
      }
      await frame.evaluate(() => {
        // Chromium can replace a document before will-frame-navigate on a CSP violation.
        // A second URL on the same scheme has to reach the native guard.
        location.href = location.href.replace(/[a-f0-9]{32}/, 'd'.repeat(32));
      });
    }
    await expect
      .poll(() =>
        app.evaluate(
          () => (globalThis as { blockedFrameNavigations?: number }).blockedFrameNavigations,
        ),
      )
      .toBe(2);
    expect(await fetchAllowed(artifact, 'https://api.vendor.test/artifact')).toBe(false);
    await expect(widget.locator('#ready')).toHaveText('Widget');
    await page.locator('#widget').evaluate((node) => node.remove());
    await expect.poll(() => proxyForApp(app)).toBe('PROXY 127.0.0.1:9');
    expect(await fetchAllowed(artifact, 'https://api.vendor.test/revoked')).toBe(false);
    await expect(artifact.locator('#ready')).toHaveText('Snapshot');
    expect(page.url().startsWith('app://koda/')).toBe(true);
    expect(network.connections()).toBe(approvedConnections);
    await network.assertOnlyApproved(app);
  } finally {
    await network.close();
  }
});

test('L03 AC 57, L14 AC 5: only the native drop can mint one grant on the attached renderer port', async ({
  desktop,
}) => {
  const { page } = await setup(desktop);
  const file = join(desktop.homeDir, 'drop.txt');
  await writeFile(file, 'Approved text');
  await page.evaluate(() => {
    for (const type of ['dragenter', 'dragover'])
      window.addEventListener(type, (event) => event.preventDefault(), true);
    window.addEventListener(
      'drop',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        const files = Array.from(event.dataTransfer?.files ?? []);
        const claim = window.koda?.grantDroppedFiles;
        if (!claim || !event.isTrusted) return;
        const grant = claim(files);
        const client = (globalThis as unknown as TestSurface).kodaFrameTest;
        const outcome = async () => {
          const grants = await grant;
          const uploaded = await client.fromPaths({ grants });
          const replay = await client.fromPaths({ grants }).then(
            () => false,
            (error: unknown) =>
              typeof error === 'object' &&
              error !== null &&
              'code' in error &&
              error.code === 'upload.grant_invalid',
          );
          const reuse = await claim(files).then(
            () => true,
            () => false,
          );
          return { size: uploaded.value[0]?.sizeBytes, rejectedReplay: replay, reuse };
        };
        (globalThis as { dropResult?: unknown }).dropResult = outcome().catch(() => null);
      },
      true,
    );
  });
  const cdp = await page.context().newCDPSession(page);
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const)
    await cdp.send('Input.dispatchDragEvent', {
      type,
      x: 60,
      y: 80,
      data: { items: [], files: [file], dragOperationsMask: 1 },
    });
  await expect
    .poll(() => page.evaluate(() => (globalThis as { dropResult?: unknown }).dropResult))
    .toEqual({ size: 13, rejectedReplay: true, reuse: false });
});
