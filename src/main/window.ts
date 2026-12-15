import { join } from 'node:path';
import { BrowserWindow, shell } from 'electron';
import { openWindowLink } from './external-links';
import { APP_ORIGIN } from './protocol';

const isMac = process.platform === 'darwin';

/** Creates the main window: sandboxed renderer, no navigation away, external links in the OS. */
export function createMainWindow(devServerUrl: string | undefined): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0b0c',
    // The renderer draws its own title bar; the OS only contributes window controls.
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: { x: 16, y: 14 },
    titleBarOverlay: isMac ? false : { color: '#00000000', symbolColor: '#b4b4b8', height: 40 },
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  window.once('ready-to-show', () => window.show());

  window.webContents.setWindowOpenHandler(({ url }) =>
    openWindowLink(url, (allowed) => void shell.openExternal(allowed)),
  );

  const allowedOrigin = devServerUrl ? new URL(devServerUrl).origin : APP_ORIGIN;
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== allowedOrigin) event.preventDefault();
  });

  if (devServerUrl) void window.loadURL(devServerUrl);
  else void window.loadURL(`${APP_ORIGIN}/index.html`);

  return window;
}
