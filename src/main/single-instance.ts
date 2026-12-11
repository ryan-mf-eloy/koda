import { app, BrowserWindow } from 'electron';

/**
 * Desktop single instance (L01 §5.1): a second launch exits; the first focuses its window.
 * Returns false in the second instance, which must quit.
 */
export function claimSingleInstance(): boolean {
  if (!app.requestSingleInstanceLock()) return false;
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  return true;
}
