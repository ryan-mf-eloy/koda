import type { KeyPair, RandomBytes } from '@koda/noise';
import type { RemoteStatus } from '@koda/contracts/views/remote';
import type { Principal } from '@koda/contracts/principal';
import type { RemoteConfig } from '@koda/contracts/entities/remote';
import { publishEvent, type ChangeFeed, type Db, type EventPublisher } from '../db';
import {
  KodaError,
  asKodaError,
  toIso,
  type Clock,
  type IdGenerator,
  type Logger,
} from '../kernel';
import { checkReach } from './addresses';
import { createConnections } from './connections';
import { deviceView, type DeviceView } from './device-rows';
import { createDevices } from './devices';
import type { FrontDeps } from './front';
import { greet, type Admission } from './greeting';
import { createLimits } from './limits';
import { createPairing } from './pairing';
import type { DeviceParticipant, RemoteLink, RemoteRpc } from './ports';
import { createServer } from './server';
import { changesOf, sameServer, type RemoteSettings, type RemoteValues } from './settings';

/** Remote access as one thing: the server, its connections, the devices and the pairings. */

export interface RemoteDeps
  extends
    EventPublisher,
    Pick<FrontDeps, 'secrets' | 'hostname' | 'shell' | 'tailnet' | 'relay' | 'bindTo' | 'aliveMs'> {
  db: Db;
  feed: ChangeFeed;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  random: RandomBytes;
  settings: RemoteSettings;
  rpc: RemoteRpc;
  hello: { coreBuildId: string; contractVersion: string };
  participants: readonly DeviceParticipant[];
  /** A2 makes it when push is set up. */
  vapidPublicKey?(): string | undefined;
}

export function createRemote(deps: RemoteDeps) {
  const { db, clock, settings } = deps;
  const limits = createLimits(deps);
  let dead = false;
  const changed = () => {
    if (dead) return;
    db.whenIdle(() =>
      db.write((tx) =>
        deps.feed.append(tx, [{ topic: 'remote', entityId: null, op: 'invalidate' }]),
      ),
    );
    for (const listener of listeners) listener();
  };
  const listeners = new Set<() => void>();

  function failed(source: string | null, reason: string): void {
    if (dead || !limits.handshakeFailed(source)) return;
    db.whenIdle(() =>
      db.write((tx) =>
        publishEvent(deps, tx, 'remote.handshake_failed', 'system', { source, reason }),
      ),
    );
  }

  const devices = createDevices({
    ...deps,
    close: (id, why) => connections.closeDevice(id, why),
  });
  const connections = createConnections({ ...deps, devices, failed, changed });
  const pairing = createPairing({
    ...deps,
    limits,
    devices,
    lifetimeDays: () => settings.read().deviceLifetimeDays,
    finished: (key) => connections.pairingFinished(key),
  });

  function admit(key: Uint8Array): Admission {
    const device = devices.byKey(key);
    if (device)
      return device.state === 'active'
        ? { as: 'device', deviceId: device.id }
        : { refused: device.state };
    if (pairing.claimedBy(key)) return { as: 'pairing', claimed: true };
    return pairing.open() ? { as: 'pairing', claimed: false } : { refused: 'unknown' };
  }
  const accept = (link: RemoteLink, keys: KeyPair) =>
    greet(link, {
      clock,
      random: deps.random,
      keys,
      hello: deps.hello,
      admit,
      failed,
      broke: (error) =>
        deps.logger.error('remote.connection_broke', { code: asKodaError(error).code }),
      open: (who, peer, wire, own) => connections.open(who, peer, wire, own),
    });

  const server = createServer({
    ...deps,
    blocked: limits.blocked,
    accept,
    closeAll: () => connections.closeAll(),
    stopPairing: () => pairing.stop(),
    daily: () => pairing.prune(),
    changed,
  });

  /** One change of the settings at a time, with what it does to the server. */
  let queue: Promise<unknown> = Promise.resolve();
  function oneByOne<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  }
  /** The server follows the settings, whoever wrote them. */
  async function follow(): Promise<void> {
    const wanted = settings.read();
    if (!wanted.enabled) return server.stop('disabled');
    if (sameServer(server.config, wanted)) return;
    // The state says why it does not listen. Nobody waits here for an answer.
    await server.start(wanted).catch(() => undefined);
  }

  const listening = () => server.state === 'listening';
  function status(): RemoteStatus {
    const values = settings.read();
    const { front, error, relay } = server;
    const vapid = deps.vapidPublicKey?.();
    return {
      enabled: values.enabled,
      state: server.state,
      reach: values.reach,
      urls: listening() && front ? [front.address.origin] : [],
      port: values.port,
      ...(values.publicOrigin === null ? {} : { publicOrigin: values.publicOrigin }),
      ...(values.tunnelClientHeader === null
        ? {}
        : { tunnelClientHeader: values.tunnelClientHeader }),
      keepAwake: values.keepAwake,
      deviceLifetimeDays: values.deviceLifetimeDays,
      ...(front?.certificate
        ? {
            tls: {
              fingerprint: front.certificate.fingerprint,
              expiresAt: toIso(front.certificate.expiresAt),
            },
          }
        : {}),
      ...(values.relayUrl !== null && relay
        ? { relay: { url: values.relayUrl, state: relay } }
        : {}),
      connections: connections.count(),
      ...(vapid === undefined ? {} : { vapidPublicKey: vapid }),
      ...(error ? { error: errorRef(error) } : {}),
    };
  }
  const view = (id: string, caller: Principal): DeviceView => {
    const device = devices.get(id);
    if (!device) throw new KodaError('remote.device_not_found');
    return deviceView(device, caller, server.front?.address.origin ?? null);
  };

  return {
    devices,
    pairing,
    connections,
    status,
    view,
    list: (caller: Principal) => devices.list().map(({ id }) => view(id, caller)),
    onChanged(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** At the start of the Core. A failure is shown in the state and stops nothing. */
    start: () =>
      oneByOne(async () => {
        // A pairing that was open when the Core ended cannot go on: its code is on no screen.
        pairing.stop();
        pairing.prune();
        await follow();
      }),
    followSettings: () => oneByOne(follow),
    /** The vault was opened, or a network is there again. */
    retry: () =>
      oneByOne(async () => {
        if (server.state === 'error') await server.network();
      }),
    networkChanged: () => oneByOne(() => server.network()),
    resumed: () => connections.checkExpiry(),
    shutdown: () => oneByOne(() => server.stop('shutdown')),
    /** At once, for a Core that ends without a drain. */
    abandon(): void {
      connections.closeAll();
      dead = true;
      server.abandon();
    },

    enable: (by: Principal) =>
      oneByOne(async () => {
        const values = settings.read();
        if (listening() && values.enabled) return;
        try {
          await server.start(values);
          await settings.write({ enabled: true }, by);
        } catch (error) {
          // What did not work is not left on, or the next start would try it without anybody asking.
          if (!values.enabled) await server.stop('disabled');
          throw error;
        }
      }),
    disable: (by: Principal) =>
      oneByOne(async () => {
        await server.stop('disabled');
        await settings.write({ enabled: false }, by);
      }),
    /** A change that fails keeps the old one, and the server that ran before runs again. */
    configure: (input: RemoteConfig, by: Principal) =>
      oneByOne(async () => {
        const old = settings.read();
        const change = changesOf(old, input);
        const next: RemoteValues = { ...old, ...change };
        checkReach(next);
        const moves = old.enabled && !sameServer(old, next);
        try {
          if (moves) await server.start(next);
          await settings.write(change, by);
        } catch (error) {
          if (moves) await server.start(old).catch(() => undefined);
          throw error;
        }
        changed();
      }),
    startPairing(
      input: { scopes: DeviceView['scopes']; expiresInDays?: number | undefined },
      by: Principal,
    ) {
      const { front, coreKey } = server;
      if (!listening() || !front || !coreKey) throw new KodaError('remote.disabled');
      const fingerprint = front.certificate?.fingerprint.replaceAll(':', '').toLowerCase();
      return pairing.start(
        input,
        { origin: front.address.origin, coreKey, ...(fingerprint ? { fingerprint } : {}) },
        by,
      );
    },
  };
}
export type Remote = ReturnType<typeof createRemote>;

function errorRef(error: KodaError): NonNullable<RemoteStatus['error']> {
  const { params } = error.messageRef;
  const plain = Object.entries(params ?? {}).filter(
    (entry): entry is [string, string | number] =>
      typeof entry[1] === 'string' || typeof entry[1] === 'number',
  );
  return {
    key: `errors.${error.code}`,
    ...(plain.length > 0 ? { params: Object.fromEntries(plain) } : {}),
  };
}
