import type { Clock } from '../../kernel';
import type { DesktopPlatform } from '../session';
import { createDeskHost } from './host';
import { createDeskWatch } from './person';
import type { DeskPipe } from './pipe';

export type { DeskPipe } from './pipe';

/** The screen of a host (L23 §5.11). The sign there has a Stop of its own, so no hotkey is asked. */
export function createDeskPlatform(deps: {
  clock: Clock;
  open(): Promise<DeskPipe>;
  locale(): string;
  /** Whether somebody is logged in at a screen that has a driver of Koda. */
  screen(): boolean;
}): DesktopPlatform & { close(): void } {
  const host = createDeskHost(deps);
  return {
    platform: 'linux',
    support: () => (deps.screen() ? 'native' : 'unavailable'),
    known: () => true,
    backend: () => 'koda-desk',
    hotkeyRegistered: () => true,
    permissions: () => host.call('computer.permissions', {}),
    host,
    person: (watch) =>
      createDeskWatch({ ...watch, clock: deps.clock, activity: () => host.activity() }),
    close: () => host.close(),
  };
}
