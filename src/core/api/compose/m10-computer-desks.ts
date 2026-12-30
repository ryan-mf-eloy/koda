import { homedir } from 'node:os';
import { join } from 'node:path';
import type { HostTarget } from '@koda/contracts/host-builds';
import { createDeskPlatform, type DeskPipe, type DesktopPlatform } from '../../computer';
import { hostTargetOf, openHostDesk, type HostLink } from '../../hosts';
import { createHostDesk } from '../../host-side/computer';
import { KodaError } from '../../kernel';
import type { ProcessSpawner } from '../../processes';
import type { HostComputer } from './m10-computer-host';
import type { HostLinks } from './m10-hosts';
import { settingOf } from './setting-of';
import type { Kernel } from './types';

/** The screens of the hosts, which `koda-desk` serves (L23 §5.11). */

/** A slow link needs some minutes for the program. */
const PLACE_MS = 300_000;

type Desk = ReturnType<typeof createDeskPlatform>;

const localeOf = (k: Pick<Kernel, 'settings'>, key: 'locale' | 'agentLocale') => () =>
  k.settings.get(key) === 'pt-BR' ? 'pt-BR' : 'en';

export interface HostDesks {
  /** The host has a screen that this version of Koda can use. */
  has(hostId: string): boolean;
  /** For a run that this computer works on: the host has no Core. */
  of(hostId: string): DesktopPlatform | undefined;
  /**
   * Puts the program where the Core of the host finds it. False: a run there has no screen. It
   * fails when the connection went meanwhile: a bundle is made once, and would never have one.
   */
  ready(hostId: string): Promise<boolean>;
  close(): void;
}

export function hostDesks(
  k: Pick<Kernel, 'clock' | 'settings' | 'logger'>,
  { rows, links, desk }: Pick<HostLinks, 'rows' | 'links' | 'desk'>,
): HostDesks {
  const over = new AbortController();
  const desks = new Map<string, Desk>();
  const placed = new WeakMap<HostLink, Promise<string | undefined>>();

  function targetOf(hostId: string): HostTarget | null {
    const { capabilities: caps } = rows.find(hostId) ?? {};
    return caps?.display.kind === 'x11'
      ? hostTargetOf(caps.os, caps.arch, caps.glibc !== undefined)
      : null;
  }
  function has(hostId: string): boolean {
    const target = targetOf(hostId);
    return target !== null && desk.offered(target);
  }
  /** One attempt for each connection. */
  function place(link: HostLink): Promise<string | undefined> {
    const signal = AbortSignal.any([over.signal, AbortSignal.timeout(PLACE_MS)]);
    const path = placed.get(link) ?? desk.place(link.hostId, signal);
    placed.set(link, path);
    path.catch(() => placed.delete(link));
    return path;
  }
  async function open(hostId: string): Promise<DeskPipe> {
    const link = await links.need(hostId, over.signal);
    const program = await place(link);
    if (program === undefined) throw new KodaError('computer.unsupported');
    return openHostDesk(link, program, over.signal);
  }

  return {
    has,
    of(hostId) {
      const known = desks.get(hostId);
      if (known || !rows.find(hostId)) return known;
      const made = createDeskPlatform({
        clock: k.clock,
        platform: 'linux',
        screen: () => has(hostId),
        locale: localeOf(k, 'locale'),
        open: () => open(hostId),
      });
      desks.set(hostId, made);
      return made;
    },
    async ready(hostId) {
      const link = links.current(hostId);
      if (!settingOf(k, 'computer.desktop.enabled') || !link || !has(hostId)) return false;
      try {
        return (await place(link)) !== undefined;
      } catch (error) {
        if (links.current(hostId) !== link)
          throw new KodaError('host.offline', { params: { hostId } });
        k.logger.warn('koda-desk is not on a host', { module: 'computer', hostId, error });
        return false;
      }
    },
    close() {
      over.abort();
      for (const one of desks.values()) one.close();
      desks.clear();
    },
  };
}

/** The screen of the user of this host, for the runs of its desktop. */
export function deskHere(
  k: Pick<Kernel, 'clock' | 'settings' | 'ports'>,
  look: HostComputer['look'],
  spawner: ProcessSpawner,
): Omit<Desk, 'close'> & { close(): Promise<void> } {
  const { osUser } = k.ports;
  const running = new Set<Promise<unknown>>();
  const home = osUser.homeDir ?? homedir();
  const open = createHostDesk({
    ...{ bin: join(home, '.koda', 'bin'), uid: process.getuid?.() ?? -1 },
    screen: look,
    async spawn(command, args) {
      const child = await spawner.spawn({
        ...{ owner: 'tool', runId: null, stepId: null, sandboxed: false, stdin: 'pipe' },
        ...{ command, args, cwd: home, env: { HOME: home } },
      });
      const over = child.exited.finally(() => running.delete(over)).catch(() => undefined);
      running.add(over);
      return child;
    },
  });
  const made = createDeskPlatform({
    clock: k.clock,
    platform: 'linux',
    screen: () => look()?.kind === 'x11',
    // The desktop says in which language its agents speak, and nothing about its own.
    locale: localeOf(k, 'agentLocale'),
    open,
  });
  return {
    ...made,
    /** The program has let go of every key and is gone. */
    async close() {
      made.close();
      await Promise.all(running);
    },
  };
}
