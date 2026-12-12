import type { Activity, MainToCoreMessage } from '@koda/contracts/host-bridge';
import type { Logger } from '../../kernel';
import type { KillSwitchBridge } from './ports';
import type { KillSwitchService } from './service';

/**
 * The OS surfaces of the kill switch (L09 §5.16): the global shortcut (catalogue id
 * `kill-switch`, L26 §5.4) and the tray item. Both engage as `local-desktop` without the vault
 * (AC 67): engaging is a narrowing. The tray is told the new state after every change.
 */

export const KILL_SWITCH_SHORTCUT_ID = 'kill-switch';

/** Catalogue key names (`ctrl`, `alt`, `shift`, `mod`, letters) → an Electron accelerator. */
export function toAccelerator(keys: readonly string[]): string {
  const names: Record<string, string> = {
    mod: 'CommandOrControl',
    ctrl: 'Control',
    alt: 'Alt',
    shift: 'Shift',
    esc: 'Escape',
    enter: 'Enter',
  };
  return keys.map((k) => names[k] ?? k).join('+');
}

export interface KillSwitchHost {
  /** Main → Core messages; returns true when the message was the kill switch's. */
  handle(message: MainToCoreMessage): boolean;
  /** Registers the global shortcut with main (keys from the catalogue or the user's override). */
  register(keys: readonly string[]): Promise<boolean>;
  stop(): void;
}

export function createKillSwitchHost(deps: {
  killSwitch: KillSwitchService;
  bridge: KillSwitchBridge;
  logger: Logger;
  /** The tray's activity counts (status module); absent → the tray is not updated from here. */
  activity: (() => Activity) | undefined;
}): KillSwitchHost {
  const engage = () => {
    deps.killSwitch.engage('local-desktop').catch((error: unknown) => {
      deps.logger.error('kill switch engage failed', { error });
    });
  };
  const syncTray = (engaged: boolean) => {
    const activity = deps.activity?.();
    if (!activity) return;
    deps.bridge
      .call('tray.setState', { activity, killSwitchEngaged: engaged })
      .catch((error: unknown) => deps.logger.warn('tray update failed', { error }));
  };
  const unsubscribe = deps.killSwitch.subscribe(syncTray);

  return {
    handle(message) {
      if (message.type === 'shortcut.fired' && message.id === KILL_SWITCH_SHORTCUT_ID) {
        engage();
        return true;
      }
      if (message.type === 'tray.action' && message.action === 'engage-kill-switch') {
        engage();
        return true;
      }
      return false;
    },
    async register(keys) {
      if (keys.length === 0) return false;
      try {
        const result = await deps.bridge.call('os.globalShortcut.register', {
          accelerator: toAccelerator(keys),
          id: KILL_SWITCH_SHORTCUT_ID,
        });
        return result.ok;
      } catch (error) {
        deps.logger.warn('kill switch shortcut not registered', { error });
        return false;
      }
    },
    stop: () => {
      unsubscribe();
    },
  };
}
