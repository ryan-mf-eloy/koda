import {
  createDesktopPlatform,
  createStopHotkey,
  STOP_SHORTCUT_ID,
  supportOf,
  type DesktopPlatform,
} from '../../computer';
import { effectiveKeys, SHORTCUT_CATALOGUE } from '@koda/contracts/shortcuts';
import { toAccelerator } from '../../guardrails';
import type { Settings } from '../../settings';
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
  settings: Pick<Settings, 'get' | 'subscribe'>,
): DesktopArea {
  const { desktop, hostBridge: bridge, runtime } = k.ports;
  if (!desktop || !bridge) {
    return { platform: undefined, start: () => undefined, close: () => undefined };
  }
  const shortcut = SHORTCUT_CATALOGUE.find(({ id }) => id === STOP_SHORTCUT_ID);
  const hotkey = createStopHotkey({
    bridge,
    logger: k.logger.child({ module: 'computer' }),
    async wanted() {
      if (!shortcut || !(await settings.get('computer.desktop.enabled'))) return null;
      const overrides = await settings.get('shortcuts.overrides', 'local-desktop');
      const keys = effectiveKeys(
        shortcut,
        overrides,
        runtime.platform === 'darwin' ? 'mac' : 'other',
      );
      return keys.length === 0 ? null : toAccelerator(keys);
    },
    changed() {
      k.db.write((tx) =>
        k.feed.append(tx, [{ topic: 'computer', entityId: null, op: 'invalidate' }]),
      );
    },
  });
  const keys = new Set<string>(['computer.desktop.enabled', 'shortcuts.overrides']);
  const off = settings.subscribe(({ key }) => {
    if (keys.has(key)) void hotkey.refresh();
  });
  return {
    platform: createDesktopPlatform({
      platform: runtime.platform,
      support: supportOf(runtime.platform, process.env),
      host: desktop.host(bridge),
      hotkeyRegistered: () => hotkey.registered(),
    }),
    start: () => void hotkey.refresh(),
    close() {
      off();
      desktop.close();
    },
  };
}
