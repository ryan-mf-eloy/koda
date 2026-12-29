import { join } from 'node:path';
import { app, type BrowserWindow } from 'electron';
import { chatRoute } from '@koda/contracts/security/deep-link';
import { focusOrOpen } from './focus';

/** Chromium can reorder argv and append its own flags. Only one standalone URI is unambiguous. */
function commandLineRoute(argv: readonly string[]): string | undefined {
  const links = argv.filter((arg) => /^koda:/i.test(arg));
  return links.length === 1 && links[0] ? chatRoute(links[0]) : undefined;
}

/** L29 §5.1. A failed lookup cannot establish that the scheme is unclaimed. */
export function registerChatProtocol(): void {
  if (!app.isPackaged) return;
  try {
    if (app.getApplicationNameForProtocol('koda://') === '') app.setAsDefaultProtocolClient('koda');
  } catch {
    // Desktop startup remains available if the OS association service is unavailable.
  }
}

export interface StartDesktop {
  (): void;
  /** Focuses the main window at `route`, or opens it there. */
  show(route: string): void;
}

/**
 * Install the OS listeners before ready to catch a macOS launch URL. Only the winning process
 * receives a start function, called once its renderer protocol and Core supervisor are in place.
 */
export function claimSingleInstance(
  open: (route?: string) => BrowserWindow,
  navigate: (window: BrowserWindow, route: string) => void,
  argv: readonly string[] = process.argv,
  testHooks = __KODA_TEST_HOOKS__,
): StartDesktop | undefined {
  // Electron binds the singleton to userData. Moving the profile later leaves
  // Chromium storage outside the locked directory. Only the test harness supplies its own.
  const isolated = __KODA_TEST_HOOKS__ && testHooks && app.commandLine.hasSwitch('user-data-dir');
  if (!app.isPackaged && !isolated) {
    app.setPath('userData', join(app.getPath('appData'), 'Koda Dev'));
  }
  if (!app.requestSingleInstanceLock()) return undefined;
  let initial = commandLineRoute(argv);
  let started = false;
  // Supervisor dialogs are also BrowserWindows. They must never receive a conversation.
  let main: BrowserWindow | undefined;
  const current = () => (main && !main.isDestroyed() ? main : undefined);
  function receive(route?: string) {
    if (!started) {
      initial = route ?? initial;
      return;
    }
    const target = current();
    focusOrOpen(target ? [target] : [], () => {
      main = open(route);
    });
    if (target && route) navigate(target, route);
  }
  app.on('second-instance', (_event, args) => receive(commandLineRoute(args)));
  app.on('open-url', (event, url) => {
    event.preventDefault();
    const route = chatRoute(url);
    if (route) receive(route);
  });
  function start() {
    started = true;
    receive(initial);
    initial = undefined;
    app.on('activate', () => {
      if (!current()) receive();
    });
  }
  return Object.assign(start, { show: receive });
}
