import type { Logger } from '../../kernel';
import type { MainBridge } from './host';

/** The id of L26 §5.4. Main stops by itself when it fires (L23 §5.7). */
export const STOP_SHORTCUT_ID = 'stop-computer-use';

/**
 * Keeps the stop hotkey registered while desktop use is on. No desktop session starts without it
 * (L23 §5.7), so only the word of the system counts.
 */
export function createStopHotkey(deps: {
  bridge: MainBridge;
  logger: Logger;
  /** The combination for Electron. Null: desktop use is off, or the person took the keys away. */
  wanted(): Promise<string | null>;
  changed(): void;
}) {
  let registered: string | null = null;
  let turn: Promise<void> = Promise.resolve();

  async function apply(): Promise<void> {
    const wanted = await deps.wanted().catch(() => null);
    if (wanted === registered) return;
    const before = registered;
    try {
      if (wanted === null) {
        await deps.bridge.call('os.globalShortcut.unregister', {
          accelerator: before ?? '',
          id: STOP_SHORTCUT_ID,
        });
        registered = null;
      } else {
        const { ok } = await deps.bridge.call('os.globalShortcut.register', {
          accelerator: wanted,
          id: STOP_SHORTCUT_ID,
        });
        // Main keeps the old keys when the system refuses the new ones. They are not the keys
        // that the settings show, so nobody may count on them.
        registered = ok ? wanted : null;
      }
    } catch {
      registered = null;
      deps.logger.warn('computer.hotkey_failed', {});
    }
    if (registered !== before) deps.changed();
  }

  return {
    /** The system gave the keys. While the person changes them the old ones work. */
    registered: () => registered !== null,
    /** Reads the settings again. One after the other, so that the last one wins. */
    refresh(): Promise<void> {
      turn = turn.then(apply);
      return turn;
    },
  };
}
