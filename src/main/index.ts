import { MAIN_TO_CORE_CALLS } from '@koda/contracts/host-bridge';
import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, powerMonitor } from 'electron';
import { CORE_PORT_REQUEST_CHANNEL, QUIT_REQUEST_CHANNEL } from '@koda/contracts/desktop-ipc';
import { AnswerBarrier } from './answer-flush';
import { CoreSupervisor } from './core-supervisor';
import { askLeaveWithoutAnswers, askQuit, supervisorUi } from './dialogs';
import { electronHost } from './electron-host';
import { hardenSessions } from './hardening';
import { applyDevCsp, registerAppScheme, serveImages, serveRenderer } from './protocol';
import { holdOsShutdown, requestQuitDecision, type QuitTrigger } from './quit-gate';
import { claimSingleInstance, registerChatProtocol } from './single-instance';
import { mainStrings, type MainStrings } from './strings';
import { exposeTestRpc } from './test-rpc';
import { createMainWindow, navigateChat } from './window';

const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const BUILD_ID = /^[A-Za-z0-9._+-]{1,128}$/;

/**
 * Data directory (L01 §5.1, L02 §5.1): `userData` of "Koda" when packaged, of "Koda Dev" when
 * unpackaged. `KODA_DATA_DIR` overrides it only in unpackaged runs (development and tests).
 */
function resolveDataDir(): string {
  if (!app.isPackaged) {
    app.setPath('userData', join(app.getPath('appData'), 'Koda Dev'));
    const override = process.env['KODA_DATA_DIR'];
    if (override) return override;
  }
  return app.getPath('userData');
}

let quitting = false;
const answers = new AnswerBarrier(
  () => askLeaveWithoutAnswers(mainStrings(app.getLocale())),
  () => quitting,
);
const startDesktop = claimSingleInstance(
  (route) => {
    const window = createMainWindow(devServerUrl, route);
    answers.watch(window);
    return window;
  },
  (window, route) => navigateChat(window, devServerUrl, route),
);

if (!startDesktop) {
  app.quit();
} else {
  registerAppScheme();
  const dataDir = resolveDataDir();
  const log = (message: string) => console.warn(`[main] ${message}`);
  // Replaced by the OS locale once the app is ready; `live` always reads the current table.
  let strings = mainStrings('en');
  const live: MainStrings = {
    get locale() {
      return strings.locale;
    },
    t: (key, params) => strings.t(key, params),
  };
  const buildId = process.env['KODA_BUILD_ID'];
  let draining: Promise<void> | undefined;
  let osShutdown = false;

  async function finishQuit(reason: 'quit' | 'os-shutdown', deadlineMs: number): Promise<void> {
    const urgent = reason === 'os-shutdown';
    const started = performance.now();
    if (!(await answers.flushAll(urgent)) || (osShutdown && !urgent)) return;
    // The OS gave the whole app one deadline, including this exchange.
    const remaining = urgent
      ? Math.max(1, deadlineMs - Math.ceil(performance.now() - started))
      : deadlineMs;
    try {
      await supervisor.stop(reason, remaining);
    } finally {
      quitting = true;
      app.quit();
    }
  }

  const drainAndQuit = (reason: 'quit' | 'os-shutdown', deadlineMs: number) => {
    if (draining && (reason !== 'os-shutdown' || osShutdown)) return draining;
    osShutdown = reason === 'os-shutdown';
    const attempt = finishQuit(reason, deadlineMs).finally(() => {
      if (draining === attempt) draining = undefined;
    });
    draining = attempt;
    return attempt;
  };

  const supervisor: CoreSupervisor = new CoreSupervisor({
    dataDir,
    appVersion: app.getVersion(),
    ...(buildId && BUILD_ID.test(buildId) ? { buildId } : {}),
    host: electronHost(),
    strings: live,
    ui: supervisorUi(live, {
      dataDir,
      restart: () => supervisor.restart(),
      retry: () => supervisor.retry(),
      quit: () => void drainAndQuit('quit', 15_000),
    }),
    log,
  });

  /** The quit gate of L01 §5.5. */
  async function gate(trigger: QuitTrigger): Promise<void> {
    if (draining && trigger !== 'os-shutdown') return;
    const decision = await requestQuitDecision(trigger, process.platform, supervisor, () =>
      supervisor.system.confirmClose(),
    );
    if (trigger === 'last-window-closed' && BrowserWindow.getAllWindows().length > 0) return;
    switch (decision.kind) {
      case 'drain':
        await drainAndQuit(decision.reason, decision.deadlineMs);
        return;
      case 'ask': {
        const answer = await askQuit(live);
        if (answer === 'stop') await drainAndQuit('quit', 15_000);
        // Keep running in background: windows close, the Core keeps working.
        if (answer === 'keep-running' && (await answers.flushAll(false))) {
          for (const w of BrowserWindow.getAllWindows()) w.destroy();
        }
        return;
      }
      case 'stay-alive':
      case 'stay-in-dock':
        return;
    }
  }

  ipcMain.on(CORE_PORT_REQUEST_CHANNEL, (event) => supervisor.requestPort(event.sender));
  // Only one of our windows may ask; the request goes through the same gate as Cmd+Q.
  ipcMain.on(QUIT_REQUEST_CHANNEL, (event) => {
    if (BrowserWindow.fromWebContents(event.sender)) void gate('quit');
  });

  void app.whenReady().then(() => {
    strings = mainStrings(app.getLocale());
    hardenSessions(devServerUrl);
    if (devServerUrl) applyDevCsp(devServerUrl);
    else serveRenderer(join(import.meta.dirname, '../renderer'));
    // L03 §5.8: remote images only through the Core's guarded fetch.
    serveImages((params) =>
      supervisor.callCore(
        'media.fetchImage',
        params,
        MAIN_TO_CORE_CALLS['media.fetchImage'].timeoutMs,
      ),
    );
    if (!__KODA_TEST_HOOKS__) registerChatProtocol();
    supervisor.start();
    startDesktop();
    powerMonitor.on('suspend', () => supervisor.notify('suspend'));
    powerMonitor.on('resume', () => supervisor.notify('resume'));
    powerMonitor.on('lock-screen', () => supervisor.notify('screen.locked'));
    powerMonitor.on('unlock-screen', () => supervisor.notify('screen.unlocked'));
    // OS shutdown: no dialog, a 5 s drain (L01 §5.5).
    powerMonitor.on('shutdown', (...args: unknown[]) => holdOsShutdown(args[0], gate));
  });

  // Windows logoff/shutdown arrives per window.
  app.on('browser-window-created', (_event, window) => {
    window.on('session-end', () => void gate('os-shutdown'));
  });
  app.on('window-all-closed', () => void gate('last-window-closed'));

  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    void gate('quit');
  });

  // Exposed for the Electron smoke test (`electronApp.evaluate`), never to the renderer.
  (globalThis as { kodaSupervisor?: CoreSupervisor }).kodaSupervisor = supervisor;
  exposeTestRpc(
    (deliver) => supervisor.requestHarnessPort(deliver),
    __KODA_TEST_HOOKS__,
    () => supervisor.coreEpoch,
  );
}
