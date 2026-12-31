import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { makeCanary } from '../../test/canaries';
import { test, type DesktopScenario } from './desktop';
import { mainWindow, rpc, supervisor } from './launch';

/** Crash reports and removal with the real app (L29 §5.9, §5.11; L01 §3.6; L02 AC 30). */

const running = (app: ElectronApplication) =>
  expect.poll(async () => (await supervisor(app)).state, { timeout: 30_000 }).toBe('running');

async function started(desktop: DesktopScenario) {
  const app = await desktop.launch();
  await mainWindow(app);
  await running(app);
  return app;
}

/** Windows has no signals. A break without a debugger ends the process as any fault does. */
function crash(pid: number) {
  if (process.platform !== 'win32') return void process.kill(pid, 'SIGSEGV');
  const call =
    '[DllImport("kernel32.dll")] public static extern bool DebugBreakProcess(System.IntPtr process);';
  execFileSync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    `Add-Type -Namespace Koda -Name Fault -MemberDefinition '${call}'
     if (-not [Koda.Fault]::DebugBreakProcess((Get-Process -Id ${pid}).Handle)) { exit 1 }`,
  ]);
}

/** A native crash of the Core and one of a window, with a dump of each. */
async function crashBoth(app: ElectronApplication, desktop: DesktopScenario) {
  desktop.dumpsMemory = true;
  const dumps = () => {
    const root = join(desktop.dataDir, 'Crashpad');
    if (!existsSync(root)) return 0;
    return readdirSync(root, { recursive: true }).filter((name) => String(name).endsWith('.dmp'))
      .length;
  };
  const before = await supervisor(app);
  if (!before.pid) throw new Error('no Core');
  crash(before.pid);
  await expect
    .poll(async () => (await supervisor(app)).coreEpoch, { timeout: 30_000 })
    .toBe(before.coreEpoch + 1);
  await running(app);
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer();
  });
  await expect.poll(dumps, { timeout: 20_000 }).toBe(2);
}

const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);

test('L29 AC 16, L02 AC 30: a crash writes and sends nothing while the reports are off', async ({
  desktop,
}) => {
  test.setTimeout(120_000);
  const server = await desktop.provider([]);
  const dsn = server.url.replace('http://', 'http://key@') + '/1';
  let app = await started(desktop);
  await rpc(app, 'settings.set', { key: 'diagnostics.crashUpload.endpoint', value: dsn });
  await crashBoth(app, desktop);
  await app.close();

  app = await started(desktop);
  expect(await rpc(app, 'app.crashUploadStatus')).toMatchObject({ enabled: false, queued: 0 });
  expect(files(join(desktop.dataDir, 'crash')).filter((n) => !n.startsWith('core-'))).toEqual([]);
  // Yes after the crash is no yes to the crash: the person had not agreed then.
  await rpc(app, 'settings.set', { key: 'diagnostics.crashUpload.enabled', value: true });
  await expect.poll(() => files(join(desktop.dataDir, 'crash'))).toContain('state.json');
  expect(files(join(desktop.dataDir, 'crash', 'outbox'))).toEqual([]);
  expect(server.requests).toEqual([]);
  await app.close();
});

test('L29 AC 16, L01 AC 29: the next start sends one report for each crash, and no memory', async ({
  desktop,
}) => {
  test.setTimeout(120_000);
  const canary = makeCanary();
  const server = await desktop.provider([
    ({ path: at }) => (at.startsWith('/api/1/envelope') ? { status: 200, text: '{}' } : undefined),
  ]);
  const dsn = server.url.replace('http://', 'http://key@') + '/1';
  let app = await started(desktop);
  await rpc(app, 'settings.set', { key: 'diagnostics.crashUpload.endpoint', value: dsn });
  await rpc(app, 'settings.set', { key: 'diagnostics.crashUpload.enabled', value: true });
  await expect.poll(() => files(join(desktop.dataDir, 'crash'))).toContain('state.json');
  // Text of a person in the memory of the Core and of the window that crash.
  await rpc(app, 'agents.create', { name: canary }).catch(() => undefined);
  await rpc(app, 'settings.profileUpdate', { displayName: canary }).catch(() => undefined);
  await crashBoth(app, desktop);
  expect(server.requests).toEqual([]);
  await app.close();

  app = await started(desktop);
  await expect.poll(() => server.requests.length, { timeout: 30_000 }).toBe(2);
  const bodies = server.requests.map(({ body }) => body);
  const events = bodies.map((body) => JSON.parse(body.split('\n')[2] ?? '') as object);
  const kinds = events.map((event) => JSON.stringify(event).match(/"process":"(\w+)"/)?.[1]);
  expect(kinds.sort()).toEqual(['core', 'renderer']);
  for (const body of bodies) {
    expect(body).not.toContain(canary);
    expect(body).not.toContain(desktop.homeDir);
    expect(body).not.toContain('MDMP');
    expect(body.length).toBeLessThan(64_000);
  }
  await expect.poll(() => files(join(desktop.dataDir, 'crash', 'outbox'))).toEqual([]);
  expect(await rpc(app, 'app.crashUploadStatus')).toMatchObject({ enabled: true, queued: 0 });
  await app.close();

  // Each dump is told once.
  app = await started(desktop);
  await rpc(app, 'settings.set', { key: 'diagnostics.crashUpload.enabled', value: false });
  await expect.poll(() => existsSync(join(desktop.dataDir, 'crash', 'state.json'))).toBe(false);
  expect(server.requests).toHaveLength(2);
  await app.close();
});

test('L01 AC 35, L29 AC 20: --prepare-removal keeps the data or takes all of it, without a window', async ({
  desktop,
}) => {
  test.setTimeout(120_000);
  const app = await started(desktop);
  await rpc(app, 'settings.set', { key: 'theme', value: 'dark' });
  const beside = await desktop.runFlag(['--prepare-removal', '--wipe-data']);
  expect(beside).toEqual({ code: 1, output: 'prepare-removal: Koda is running; quit it first\n' });
  await app.close();

  const keep = await desktop.runFlag(['--prepare-removal']);
  expect(keep).toEqual({ code: 0, output: 'wake-timers: ok\nlogin-item: ok\n' });
  expect(statSync(join(desktop.dataDir, 'koda.db')).size).toBeGreaterThan(0);

  const all = await desktop.runFlag(['--prepare-removal', '--wipe-data']);
  expect(all).toEqual({
    code: 0,
    output: 'wake-timers: ok\nlogin-item: ok\nsecrets: ok\ndata: ok\n',
  });
  expect(files(desktop.dataDir)).toEqual([]);
  if (process.platform === 'linux') {
    const autostart = join(desktop.homeDir, '.config', 'autostart');
    for (const name of files(autostart))
      expect(readFileSync(join(autostart, name), 'utf8')).not.toContain('koda');
  }
});
