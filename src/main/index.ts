import { join } from 'node:path';
import { app, BrowserWindow, ipcMain } from 'electron';
import { CORE_PORT_REQUEST_CHANNEL } from '@koda/contracts/desktop-ipc';
import { CoreSupervisor } from './core-supervisor';
import { hardenSessions } from './hardening';
import { applyDevCsp, registerAppScheme, serveRenderer } from './protocol';
import { claimSingleInstance } from './single-instance';
import { createMainWindow } from './window';

const isMac = process.platform === 'darwin';
const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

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

if (!claimSingleInstance()) {
  app.quit();
} else {
  registerAppScheme();
  const supervisor = new CoreSupervisor({
    dataDir: resolveDataDir(),
    appVersion: app.getVersion(),
    log: (message) => console.warn(`[main] ${message}`),
  });

  ipcMain.on(CORE_PORT_REQUEST_CHANNEL, (event) => supervisor.requestPort(event.sender));

  void app.whenReady().then(() => {
    hardenSessions();
    if (devServerUrl) applyDevCsp(devServerUrl);
    else serveRenderer(join(import.meta.dirname, '../renderer'));
    supervisor.start();
    createMainWindow(devServerUrl);
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow(devServerUrl);
    });
  });

  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });

  // Stop the Core before quitting (L01 §4.2 drain; M0 has no runs to wait for).
  let quitting = false;
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void supervisor.stop().finally(() => app.quit());
  });

  // Exposed for the Electron smoke test (`electronApp.evaluate`), never to the renderer.
  (globalThis as { kodaSupervisor?: CoreSupervisor }).kodaSupervisor = supervisor;
}
