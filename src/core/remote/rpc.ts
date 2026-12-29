import type { RemoteService } from '@koda/contracts/rpc/connection-service';
import type { ConnectionCaller } from '@koda/contracts/rpc/connection-service';
import type { ChangeFeed } from '../db';
import { KodaError, type Clock } from '../kernel';
import type { ProvenPeer } from './pairing';
import { pairingStream } from './pairing-stream';
import type { Remote } from './service';

/** The procedures of L24 §3.1 that this module answers. Who may call which is the API's to check. */
export function remoteApi(remote: Remote, deps: { clock: Clock; feed: ChangeFeed }): RemoteService {
  const done = <T>(value: T) => ({ value, changeSeq: deps.feed.head() });
  const ok = () => done({ ok: true as const });
  const isPhone = (caller: ConnectionCaller) => caller.principal === 'pairing';
  /** What the handshake of this very connection proved. Nothing that the phone says replaces it. */
  function phone(caller: ConnectionCaller): ProvenPeer {
    const peer = isPhone(caller) ? remote.connections.peerOf(caller.clientId) : undefined;
    if (!peer) throw new KodaError('remote.pairing_invalid');
    return peer;
  }

  return {
    status: () => remote.status(),
    configure: async ({ idempotencyKey: _key, ...input }, { principal }) => {
      await remote.configure(input, principal);
      return done(remote.status());
    },
    enable: async (_input, { principal }) => {
      await remote.enable(principal);
      return done(remote.status());
    },
    disable: async (_input, { principal }) => {
      await remote.disable(principal);
      return done(remote.status());
    },
    pairing: {
      start(input, { principal }) {
        // The room of a host needs a Core on that host, and no host has one yet (R4482).
        if (input.hostId !== undefined) throw new KodaError('host.autonomy_requires_core');
        return done(remote.startPairing(input, principal));
      },
      claim(input, caller) {
        const result = remote.pairing.claim(input, phone(caller));
        remote.connections.claimed(caller.clientId);
        return done(result);
      },
      approve(input, { principal }) {
        const { id } = remote.pairing.approve(input, principal);
        return done(remote.view(id, principal));
      },
      reject({ pairingId }) {
        remote.pairing.reject(pairingId);
        return ok();
      },
      result({ pairingId }, caller) {
        const peer = isPhone(caller) ? phone(caller) : undefined;
        return pairingStream(deps.clock, remote.pairing.watch(pairingId, peer), caller.signal);
      },
    },
    devices: {
      list: (_input, { principal }) => remote.list(principal),
      update({ idempotencyKey: _key, ...change }, { principal }) {
        remote.devices.update(change);
        return done(remote.view(change.id, principal));
      },
      renew({ id, days }, { principal }) {
        remote.devices.renew(id, days ?? remote.status().deviceLifetimeDays, principal);
        remote.connections.checkExpiry();
        return done(remote.view(id, principal));
      },
      revoke({ id }, { principal }) {
        remote.devices.revoke(id, principal);
        return ok();
      },
    },
  };
}
