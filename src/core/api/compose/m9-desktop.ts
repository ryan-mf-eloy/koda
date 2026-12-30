import {
  createDesktopPlatform,
  createWaylandChoice,
  STOP_SHORTCUT_ID,
  supportOf,
  type DesktopPlatform,
} from '../../computer';
import type { SettingsService, ShortcutHold } from '../../settings';
import { portalTokens } from './m9-wayland';
import type { Kernel } from './types';

export interface DesktopArea {
  /** Undefined in a headless Core: it has no screen. */
  platform: DesktopPlatform | undefined;
  start(): void;
  close(): void;
}

/** Main's half of desktop use, and the stop hotkey (L23 §5.4, §5.7). */
export function buildDesktop(
  k: Kernel,
  { settings, holdShortcut }: Pick<SettingsService, 'settings' | 'holdShortcut'>,
  secrets: Parameters<typeof portalTokens>[1],
  /** Ends every session that has the screen. */
  endSessions: () => Promise<unknown>,
): DesktopArea {
  const { desktop, hostBridge: bridge, runtime } = k.ports;
  if (!desktop || !bridge) {
    return { platform: undefined, start: () => undefined, close: () => undefined };
  }
  // No desktop session starts without the hotkey (L23 §5.7), so only the word of the system counts.
  let held: ShortcutHold | undefined;
  let closed = false;
  let turn: Promise<void> = Promise.resolve();
  function changed(): void {
    if (closed) return;
    k.db.write((tx) =>
      k.feed.append(tx, [{ topic: 'computer', entityId: null, op: 'invalidate' }]),
    );
  }
  const end = () =>
    endSessions().catch((error: unknown) =>
      k.logger.warn('computer.end_failed', { module: 'computer', error }),
    );
  /** The keys were taken away or changed. A session does not go on without them. */
  function keysChanged(): void {
    changed();
    if (!closed && held && !held.registered()) void end();
  }
  async function hold(): Promise<void> {
    const on = await settings.get('computer.desktop.enabled').catch(() => false);
    if (closed || on === (held !== undefined)) return;
    if (on) {
      held = holdShortcut(STOP_SHORTCUT_ID, keysChanged);
      return;
    }
    // The sessions first: none lives without the keys that stop it.
    await end();
    if (closed) return;
    const had = held?.registered();
    held?.release();
    held = undefined;
    if (had) changed();
  }
  const refresh = () => (turn = turn.then(hold));

  const support = supportOf(runtime.platform, process.env);
  const host = desktop.host(bridge, portalTokens(k, secrets));
  const wayland =
    support === 'wayland-no-portal'
      ? createWaylandChoice({
          host,
          uinputOptIn: () => settings.get('computer.desktop.uinputOptIn'),
          changed,
        })
      : undefined;
  const lookAgain = async () => {
    // The question starts a process, so nobody asks it for a feature that is off.
    if (wayland && (await settings.get('computer.desktop.enabled'))) await wayland.refresh();
  };
  const look = () =>
    void lookAgain().catch((error: unknown) =>
      k.logger.warn('computer.wayland_unknown', { module: 'computer', error }),
    );
  const off = settings.subscribe(({ key }) => {
    if (key === 'computer.desktop.enabled') void refresh();
    if (key === 'computer.desktop.enabled' || key === 'computer.desktop.uinputOptIn') look();
  });
  return {
    platform: createDesktopPlatform({
      platform: runtime.platform,
      support,
      wayland,
      host,
      hotkeyRegistered: () => held?.registered() ?? false,
    }),
    start() {
      void refresh();
      look();
    },
    close() {
      closed = true;
      off();
      held?.release();
      desktop.close();
    },
  };
}
