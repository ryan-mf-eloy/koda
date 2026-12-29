import {
  createDesktopPlatform,
  STOP_SHORTCUT_ID,
  supportOf,
  type DesktopPlatform,
} from '../../computer';
import type { SettingsService, ShortcutHold } from '../../settings';
import type { Kernel } from './types';

export interface DesktopArea {
  /** Absent: this Core has no main process, so it has no screen. */
  platform: DesktopPlatform | undefined;
  start(): void;
  close(): void;
}

/** Main's half of desktop use, and the stop hotkey (L23 §5.4, §5.7). */
export function buildDesktop(
  k: Kernel,
  settings: Pick<SettingsService, 'settings' | 'holdShortcut'>,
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
  async function apply(): Promise<void> {
    const on = await settings.settings.get('computer.desktop.enabled').catch(() => false);
    if (closed || on === (held !== undefined)) return;
    if (on) {
      held = settings.holdShortcut(STOP_SHORTCUT_ID, changed);
      return;
    }
    const had = held?.registered();
    held?.release();
    held = undefined;
    if (had) changed();
  }
  const refresh = () => (turn = turn.then(apply));
  const off = settings.settings.subscribe(({ key }) => {
    if (key === 'computer.desktop.enabled') void refresh();
  });
  return {
    platform: createDesktopPlatform({
      platform: runtime.platform,
      support: supportOf(runtime.platform, process.env),
      host: desktop.host(bridge),
      hotkeyRegistered: () => held?.registered() ?? false,
    }),
    start: () => void refresh(),
    close() {
      closed = true;
      off();
      held?.release();
      desktop.close();
    },
  };
}
