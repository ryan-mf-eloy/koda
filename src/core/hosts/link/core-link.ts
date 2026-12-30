import type { Duplex } from 'node:stream';
import type { LinkMeta } from '@koda/contracts/link';
import {
  asKodaError,
  isKodaError,
  KodaError,
  type Clock,
  type KodaErrorCode,
  type Logger,
} from '../../kernel';
import { compatibilityOf } from '../../link';
import type { HostLink } from '../ports';
import { backoffMs } from '../ssh/link-state';
import { endOf, openLink } from './open';
import type { CoreLinkStatus, CoreSession, HomeServices, HostHello } from './ports';
import { givesUp, nextCoreLink, type CoreLinkEvent } from './table';

/** The link with the Core of one host for as long as one SSH connection lasts (L24b §4.4, §5.14). */

/** How the version of the Core that answers goes with this desktop (L24b §5.22). */
export type CoreMeeting = 'fits' | 'contract' | 'newer';

export interface CoreLinkDeps {
  clock: Clock;
  random(): number;
  logger: Logger;
  /** What this desktop says about itself in the challenge. */
  meta: LinkMeta;
  /** SHA-256 of the token of this host. `vault.locked` while nobody can read it. */
  key(hostId: string): Uint8Array | undefined;
  /** The socket of the host's Core. `host.unreachable` when nobody listens there. */
  dial(ssh: HostLink, signal: AbortSignal): Promise<Duplex>;
  /** Starts the Core of this namespace, and returns when it listens (L24b §5.13). */
  start(ssh: HostLink, signal: AbortSignal): Promise<void>;
  home(hostId: string): HomeServices;
  hello(session: Pick<CoreSession, 'call' | 'hostId'>): Promise<HostHello>;
  /** The steps after the handshake. They end the link when they throw. */
  steps(session: CoreSession, hello: HostHello): Promise<void>;
  /**
   * A Core answers. Unless both sides fit, only `system.v1` works until somebody updates one of them
   * (§5.22).
   */
  onMet(session: CoreSession, coreVersion: string, meeting: CoreMeeting): void;
  /** Whether this link is still for a Core that anybody wants. */
  hasCore(hostId: string): boolean;
  /** The listener did not know the key. */
  onRefused(hostId: string): void;
}

/** Mutable, and read by the service of all hosts. */
export interface CoreEntry {
  readonly hostId: string;
  status: CoreLinkStatus;
  session: CoreSession | undefined;
  /** Times of the starts that failed (L24b §4.4). They outlive a connection. */
  readonly starts: number[];
  /** Attempts that ended without `ready`. */
  attempts: number;
}

export interface CoreRun {
  /** A person asked, or the machine woke up: what waits is tried now. */
  nudge(byPerson: boolean): void;
  readonly done: Promise<void>;
}

const code = (error: unknown): KodaErrorCode => asKodaError(error).code;

export function runCoreLink(
  deps: CoreLinkDeps,
  entry: CoreEntry,
  ssh: HostLink,
  set: (entry: CoreEntry, status: CoreLinkStatus) => void,
): CoreRun {
  const { clock, logger } = deps;
  const { hostId } = entry;
  const over = new AbortController();
  void ssh.lost.then(() => over.abort());
  const { signal } = over;
  let wake: ((byPerson: boolean) => void) | undefined;
  /** A person asked while a link was open. Its end is not a failure that has to wait. */
  let asked = false;

  function to(event: CoreLinkEvent, error: KodaErrorCode | null = null): void {
    const state = nextCoreLink(entry.status.state, event);
    if (state) set(entry, { state, error });
  }

  /** Waits for the back-off, or for ever when only a person helps. */
  function pause(ms: number | null): Promise<'timer' | 'user' | 'ssh-lost'> {
    return new Promise((resolve) => {
      const end = (event: 'timer' | 'user' | 'ssh-lost') => {
        cancel();
        wake = undefined;
        asked = false;
        signal.removeEventListener('abort', lost);
        resolve(event);
      };
      const lost = () => end('ssh-lost');
      const cancel = ms === null ? () => undefined : clock.setTimer(ms, () => end('timer'));
      wake = (byPerson) => {
        if (byPerson) end('user');
        else if (ms !== null) end('timer');
      };
      if (signal.aborted) return lost();
      if (asked) return end('user');
      signal.addEventListener('abort', lost, { once: true });
    });
  }

  async function begin(): Promise<Duplex | undefined> {
    try {
      return await deps.dial(ssh, signal);
    } catch (error) {
      if (signal.aborted || code(error) !== 'host.unreachable') throw error;
    }
    to('nobody');
    try {
      await deps.start(ssh, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      logger.warn('the Core of a host did not start', { hostId, error });
      const last = givesUp(entry.starts, clock.now());
      to(last ? 'gave-up' : 'start-failed', last ? 'host.core_down' : code(error));
      return undefined;
    }
    to('started');
    return deps.dial(ssh, signal);
  }

  function keyOf(stream: Duplex): Uint8Array {
    try {
      const key = deps.key(hostId);
      if (key) return key;
    } catch (error) {
      stream.destroy();
      throw error;
    }
    stream.destroy();
    throw new KodaError('host.link_auth_failed');
  }

  /** One attempt, from the open stream to the end of its link. */
  async function link(stream: Duplex): Promise<void> {
    const key = keyOf(stream);
    const side = { key, namespace: ssh.namespace, meta: deps.meta, home: deps.home(hostId) };
    const { call, channel, meta } = await openLink(stream, side, { clock, logger, signal });
    const ended = new AbortController();
    void channel.closed.then(() => ended.abort());
    let settle = { ready: () => {}, failed: (_: unknown) => {} };
    const ready = new Promise<void>((resolve, reject) => {
      settle = { ready: resolve, failed: reject };
    });
    ready.catch(() => undefined);
    const drop = () => channel.cut();
    try {
      const { contractVersion, coreVersion } = await call.system.v1.version({});
      const session: CoreSession = {
        ...{ hostId, namespace: ssh.namespace, call, meta, contractVersion },
        ...{ signal: ended.signal, ready, drop },
      };
      entry.session = session;
      const newer = meta.schemaVersion > deps.meta.schemaVersion;
      if (newer || compatibilityOf(contractVersion) !== deps.meta.contractMajor) {
        settle.failed(new KodaError(newer ? 'host.core_newer' : 'host.core_incompatible'));
        to('other-version', newer ? 'host.core_newer' : 'host.core_incompatible');
        deps.onMet(session, coreVersion, newer ? 'newer' : 'contract');
      } else {
        const hello = await deps.hello(session);
        to('hello');
        deps.onMet(session, coreVersion, 'fits');
        await deps.steps(session, hello);
        entry.attempts = 0;
        settle.ready();
      }
      await channel.closed;
    } catch (error) {
      const end = await endOf(channel, error);
      settle.failed(end);
      channel.cut();
      throw end;
    } finally {
      entry.session = undefined;
    }
  }

  async function turns(): Promise<void> {
    to('ssh-online');
    while (!signal.aborted && deps.hasCore(hostId)) {
      const { state } = entry.status;
      if (state !== 'probing') {
        const waits = state === 'absent' || state === 'busy';
        if (waits) entry.attempts += 1;
        to(await pause(waits ? backoffMs(entry.attempts - 1, deps.random) : null));
        continue;
      }
      try {
        const stream = await begin();
        if (!stream) continue;
        to('answers');
        await link(stream);
        to('lost');
      } catch (error) {
        const why = code(error);
        if (why === 'host.link_auth_failed') deps.onRefused(hostId);
        if (!signal.aborted && !(isKodaError(error) && error.code === 'host.offline'))
          logger.warn('the link with the Core of a host ended', { hostId, error });
        to(why === 'host.link_busy' ? 'rival' : 'lost', why);
      }
    }
    to('ssh-lost');
  }
  return {
    nudge(byPerson) {
      if (wake) wake(byPerson);
      else asked ||= byPerson;
    },
    done: turns(),
  };
}
