import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { type Electron, expect, type ElectronApplication, type Page } from '@playwright/test';

/** Helpers of the Electron smoke tests: launch on a temp data dir, find the main window, RPC. */

export interface SupervisorView {
  pid: number | undefined;
  coreEpoch: number;
  state: string;
}

const APP_URL = /^app:\/\/koda\//;

/** The desktop takes Electron's profile lock before it resolves KODA_DATA_DIR. */
function desktopArgs(profile: string): string[] {
  return [
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    `--user-data-dir=${profile}`,
    '.',
  ];
}

/** A real second executable sharing the first desktop's profile lock. */
export async function launchAgain(
  app: ElectronApplication,
  env: Record<string, string>,
  profile: string,
  args: string[] = [],
) {
  const start = performance.now();
  const second = spawn(app.process().spawnfile, [...desktopArgs(profile), ...args], {
    env,
    stdio: 'ignore',
    timeout: 1_000,
    killSignal: 'SIGKILL',
  });
  const [exitCode, signal] = await once(second, 'exit');
  const elapsed = performance.now() - start;
  expect({ exitCode, signal }).toEqual({ exitCode: 0, signal: null });
  expect(elapsed).toBeLessThanOrEqual(1_000);
}

const repliesByApp = new WeakMap<ElectronApplication, unknown[]>();

/** No parent environment merge. Only the isolated scenario may construct this environment. */
export async function launch(
  electron: Electron,
  env: Record<string, string>,
  profile: string,
  replies: unknown[],
  args: string[] = [],
): Promise<ElectronApplication> {
  const app = await electron.launch({ args: [...desktopArgs(profile), ...args], env });
  repliesByApp.set(app, replies);
  return app;
}

/**
 * The window showing the renderer. `firstWindow()` is not enough: on a fresh data dir the
 * supervisor's "Updating your data…" window (L01 §5.1) can open first, and the main window starts
 * on `about:blank` until its `loadURL` commits. Waits for a window that has navigated to the app.
 */
export async function mainWindow(app: ElectronApplication, timeout = 30_000): Promise<Page> {
  await app.firstWindow();
  const find = () => app.windows().find((window) => APP_URL.test(window.url()));
  try {
    await expect.poll(() => find() !== undefined, { timeout }).toBe(true);
  } catch (cause) {
    // Report only lifecycle state. A full URL may contain a private route or inline document.
    const state = await app
      .evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map(({ webContents }) => {
          const url = webContents.getURL();
          return {
            document:
              !url || url === 'about:blank'
                ? 'blank'
                : url.startsWith('app://koda/')
                  ? 'app'
                  : 'other',
            loading: webContents.isLoadingMainFrame(),
            crashed: webContents.isCrashed(),
          };
        }),
      )
      .catch(() => null);
    throw new Error(`Desktop navigation failed: ${JSON.stringify(state)}`, { cause });
  }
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
  repliesByApp.get(app)?.push(outcome);
  if (!outcome.ok) throw new Error(`${path} failed: ${outcome.code}`);
  return outcome.value as T;
}
