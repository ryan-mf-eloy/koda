import type { KeyPair } from '@koda/noise';
import type { RemoteReach, RemoteServerState } from '@koda/contracts/views/remote';
import type { EventPayload } from '@koda/contracts/events';
import { publishEvent, type Db, type EventPublisher } from '../db';
import { KodaError, asKodaError, type CancelTimer, type Logger } from '../kernel';
import { checkReach, type ReachConfig } from './addresses';
import { openFront, type Front, type FrontDeps } from './front';
import { coreKeys } from './keys';
import type { RelayState } from './ports';
import { serverStep, type ServerEvent } from './states';

/** The one server of remote access and its states (L24 §4.1). One change runs at a time. */

const DAY_MS = 86_400_000;
type StopReason = EventPayload<'remote.server_stopped'>['reason'];

export interface ServerDeps extends EventPublisher, Omit<FrontDeps, 'relayChanged'> {
  db: Db;
  logger: Logger;
  /** Ends every connection, before the sockets close. */
  closeAll(): void;
  /** A pairing cannot go on without a server. A new bind of the same address does not end it. */
  stopPairing(): void;
  /** Once a day while the server listens. */
  daily(): void;
  changed(): void;
}

export function createServer(deps: ServerDeps) {
  const { clock } = deps;
  let state: RemoteServerState = 'off';
  let config: ReachConfig | undefined;
  let keys: KeyPair | undefined;
  let front: Front | undefined;
  let relay: RelayState | undefined;
  let error: KodaError | undefined;
  let cancelDaily: CancelTimer | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  /** The database is closed or will be at once. Nothing is written or opened any more. */
  let dead = false;

  function run<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  }
  function step(event: ServerEvent, why?: KodaError): boolean {
    if (dead) return false;
    const next = serverStep(state, event);
    if (!next) return false;
    state = next;
    error = next === 'error' ? why : undefined;
    deps.changed();
    return true;
  }
  function tell(reach: RemoteReach, stopped?: StopReason): void {
    if (dead) return;
    deps.db.write((tx) => {
      if (stopped)
        publishEvent(deps, tx, 'remote.server_stopped', 'system', { reach, reason: stopped });
      else {
        const port = config?.port ?? 0;
        publishEvent(deps, tx, 'remote.server_started', 'system', { reach, port });
      }
    });
  }
  function everyDay(): void {
    cancelDaily = clock.setTimer(DAY_MS, () => {
      everyDay();
      deps.daily();
      void run(async () => {
        if (state !== 'listening' || !front) return;
        try {
          await front.renew();
          deps.changed();
        } catch (problem) {
          deps.logger.warn('remote.certificate_not_renewed', { code: asKodaError(problem).code });
          // Another try comes tomorrow, for as long as the old one is good.
          if (clock.now() + DAY_MS < (front.certificate?.expiresAt ?? Infinity)) return;
          await close('error');
          step('cert_expired', asKodaError(problem));
        }
      });
    });
  }
  async function close(reason: StopReason): Promise<void> {
    cancelDaily?.();
    cancelDaily = undefined;
    const old = front;
    front = undefined;
    relay = undefined;
    if (!old) return;
    if (reason !== 'rebind') deps.stopPairing();
    deps.closeAll();
    try {
      await old.close();
    } catch (problem) {
      deps.logger.warn('remote.close_failed', { code: asKodaError(problem).code });
    }
    if (config) tell(config.reach, reason);
  }
  /** From `starting` to `listening` or `error`. */
  async function open(next: ReachConfig): Promise<void> {
    if (dead) throw new KodaError('core.shutting_down');
    config = next;
    try {
      checkReach(next);
      if (!deps.secrets.unlocked()) throw new KodaError('vault.locked');
      keys ??= await coreKeys(deps.secrets, deps.random);
      front = await openFront(next, keys, {
        ...deps,
        relayChanged(now) {
          relay = now;
          // The client goes on trying, and the state follows it (L24 §4.1).
          if (now === 'error') step('failed', new KodaError('remote.relay_unreachable'));
          else if (now === 'attached' && state === 'error') {
            step('enable');
            step('attached');
          } else deps.changed();
        },
      });
    } catch (problem) {
      const failure = asKodaError(problem);
      step('failed', failure);
      throw failure;
    }
    if (dead) {
      await front.close();
      throw new KodaError('core.shutting_down');
    }
    tell(next.reach);
    everyDay();
    step('attached');
  }

  return {
    /** Listens as `next` says, or throws and stays in `error`. */
    start: (next: ReachConfig) =>
      run(async () => {
        const moves = state === 'listening';
        if (front) {
          deps.stopPairing();
          await close('rebind');
        }
        step(moves ? 'network' : 'enable');
        await open(next);
      }),
    stop: (reason: 'disabled' | 'shutdown') =>
      run(async () => {
        if (state === 'off') return;
        step('disable');
        await close(reason);
        step('closed');
        config = undefined;
        relay = undefined;
      }),
    /** The computer came back to a network. Only a listener that others reach has to move. */
    network: () =>
      run(async () => {
        const current = config;
        if (!current || (state === 'listening' && current.reach !== 'lan')) return;
        if (state !== 'listening' && state !== 'error') return;
        await close('rebind');
        step('network');
        await open(current);
      }).catch(() => undefined),
    /** For a Core that closes without a drain: the sockets end, and nothing is written. */
    abandon(): void {
      dead = true;
      cancelDaily?.();
      cancelDaily = undefined;
      const old = front;
      front = undefined;
      void old?.close().catch(() => undefined);
    },
    /** Waits for the changes that were asked for. */
    settled: () => run(() => Promise.resolve()),
    get state() {
      return state;
    },
    get config() {
      return config;
    },
    get error() {
      return error;
    },
    get relay() {
      return relay;
    },
    get front() {
      return front;
    },
    get coreKey() {
      return keys?.publicKey;
    },
  };
}
export type RemoteServer = ReturnType<typeof createServer>;
