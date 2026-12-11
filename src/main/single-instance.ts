import { app, BrowserWindow } from 'electron';
import { focusOrOpen } from './focus';

/**
 * Desktop single instance (L01 §5.1): a second launch exits; the first focuses its window, or
 * opens one with `openWindow` when none is left. Returns false in the second instance, which must
 * quit.
 */
export function claimSingleInstance(openWindow: () => void): boolean {
  if (!app.requestSingleInstanceLock()) return false;
  app.on('second-instance', () => focusOrOpen(BrowserWindow.getAllWindows(), openWindow));
  return true;
}
