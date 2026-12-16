import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  _electron as electron,
  expect,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

/** Helpers of the Electron smoke tests: launch on a temp data dir, find the main window, RPC. */

export interface SupervisorView {
  pid: number | undefined;
  coreEpoch: number;
  state: string;
}

const APP_URL = /^app:\/\/koda\//;

/** The desktop takes Electron's profile lock before it resolves KODA_DATA_DIR. */
export function desktopArgs(profile?: string): string[] {
  return [
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    ...(profile ? [`--user-data-dir=${profile}`] : []),
    '.',
  ];
}

export function desktopHome(dataDir: string) {
  return { HOME: dataDir, USERPROFILE: dataDir, XDG_CONFIG_HOME: dataDir, APPDATA: dataDir };
}

/** A real second executable sharing the first desktop's profile lock. */
export async function launchAgain(
  app: ElectronApplication,
  dataDir: string,
  profile: string,
  args: string[] = [],
) {
  const start = performance.now();
  const second = spawn(app.process().spawnfile, [...desktopArgs(profile), ...args], {
    env: {
      ...desktopHome(dataDir),
      KODA_DATA_DIR: dataDir,
      DISPLAY: process.env['DISPLAY'],
      XAUTHORITY: process.env['XAUTHORITY'],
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
}

/** Launches the built app (`out/`) on `dataDir`, with `env` added to the parent's environment. */
export function launch(
  dataDir: string,
  env: Record<string, string> = {},
  profile?: string,
  args: string[] = [],
): Promise<ElectronApplication> {
  const full: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'NODE_OPTIONS') full[key] = value;
  }
  return electron.launch({
    args: [...desktopArgs(profile), ...args],
    env: { ...full, ...env, KODA_DATA_DIR: dataDir },
  });
}

/**
 * The window showing the renderer. `firstWindow()` is not enough: on a fresh data dir the
 * supervisor's "Updating your data…" window (L01 §5.1) can open first, and the main window starts
 * on `about:blank` until its `loadURL` commits. Waits for a window that has navigated to the app.
 */
export async function mainWindow(app: ElectronApplication, timeout = 30_000): Promise<Page> {
  await app.firstWindow();
  const find = () => app.windows().find((window) => APP_URL.test(window.url()));
  await expect.poll(() => find() !== undefined, { timeout }).toBe(true);
  const page = find();
  if (!page) throw new Error('no window reached the app');
  await page.waitForLoadState('domcontentloaded');
  return page;
}

export function supervisor(app: ElectronApplication): Promise<SupervisorView> {
  return app.evaluate(() => {
    const s = (globalThis as { kodaSupervisor?: SupervisorView }).kodaSupervisor;
    if (!s) throw new Error('supervisor not exposed');
    return { pid: s.pid, coreEpoch: s.coreEpoch, state: s.state };
  });
}

type TestRpcOutcome = { ok: true; value: unknown } | { ok: false; code: string };

/**
 * A procedure call through main's test-build harness port (`src/main/test-rpc.ts`): a real
 * window-type port to the Core, principal `local-desktop`. Throws with the error code.
 */
export async function rpc<T = unknown>(
  app: ElectronApplication,
  path: string,
  input: unknown = {},
): Promise<T> {
  const outcome = await app.evaluate(
    (_electron, [p, i]) => {
      const call = (
        globalThis as { kodaTestRpc?: (path: string, input: unknown) => Promise<TestRpcOutcome> }
      ).kodaTestRpc;
      if (!call) throw new Error('kodaTestRpc missing: build with --mode test');
      return call(p, i);
    },
    [path, input] as const,
  );
  if (!outcome.ok) throw new Error(`${path} failed: ${outcome.code}`);
  return outcome.value as T;
}
