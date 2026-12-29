import type { InputBackend } from '@koda/contracts/computer-driver';
import type { DesktopSupport } from '@koda/contracts/views';
import type { DesktopHost } from '../ports';

/** Which way into a Wayland desktop there is. */
export interface WaylandChoice {
  support(): DesktopSupport;
  backend(): InputBackend;
  /** Asks the desktop again. Two questions at once are one. */
  refresh(): Promise<void>;
}

/**
 * The portal, or `uinput` when there is no portal and the person chose it (L23 §5.4). Nothing takes
 * the place of the portal by itself: `uinput` reaches every program, and the X server beside a
 * compositor reaches a few.
 */
export function createWaylandChoice(deps: {
  host: DesktopHost;
  uinputOptIn(): Promise<boolean>;
  /** The answer is another one than before. */
  changed(): void;
}): WaylandChoice {
  let portal = false;
  let uinput = false;
  let asking: Promise<void> | undefined;

  async function ask(): Promise<void> {
    const before = `${portal} ${uinput}`;
    uinput = await deps.uinputOptIn();
    try {
      // On Wayland the driver answers whether the portal gives the pointer and the keyboard.
      portal = (await deps.host.call('computer.selfTest', { kind: 'input' })).ok;
    } catch {
      portal = false;
    }
    if (`${portal} ${uinput}` !== before) deps.changed();
  }

  return {
    support: () => (portal ? 'wayland-portal' : 'wayland-no-portal'),
    backend: () => (!portal && uinput ? 'uinput' : 'wayland-portal'),
    refresh() {
      asking ??= ask().finally(() => (asking = undefined));
      return asking;
    },
  };
}
