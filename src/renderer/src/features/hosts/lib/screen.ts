import type { HostDetailView } from '@/services';

/** What an agent can do with the screen of a host, or the reason why it can do nothing (L23 §5.11). */
export type HostScreen =
  'unknown' | 'none' | 'wayland' | 'mac' | 'windows' | 'processor' | 'off' | 'ready';

/**
 * Koda has one driver for the screen of a host: Linux with X11 on x86-64 (R4490). `on` is the
 * switch of the person for the control of a screen.
 */
export function hostScreen(
  { capabilities: caps }: Pick<HostDetailView, 'capabilities'>,
  on: boolean | undefined,
): HostScreen {
  if (!caps) return 'unknown';
  switch (caps.display.kind) {
    case null:
      return 'none';
    case 'wayland':
      return 'wayland';
    case 'aqua':
      return 'mac';
    case 'win-interactive':
      return 'windows';
    case 'x11':
      if (!['x86_64', 'amd64', 'x64'].includes(caps.arch.toLowerCase())) return 'processor';
      return on === undefined ? 'unknown' : on ? 'ready' : 'off';
  }
}
