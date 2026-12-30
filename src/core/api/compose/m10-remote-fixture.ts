import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/websocket';
import { WebSocket } from 'ws';
import { expect, onTestFinished } from 'vitest';
import { newKeyPair, sasOf, type KeyPair } from '@koda/noise';
import { RefusedTextSchema } from '@koda/contracts/entities/remote';
import type { DeviceScope } from '@koda/contracts/procedure-meta';
import type { KodaClient } from '@koda/contracts/rpc';
import {
  connected,
  freePort,
  random,
  type Phone,
  type PhoneOptions,
} from '../../../../test/fixtures/m10-remote-phone';
import { POLL, type Desktop } from './m4-fixture';

/** The phone of the user against a composed Core: real sockets, the real handshake, the real API. */

/** What the desktop proposes for a phone (L24 §5.4). */
const DEFAULTS: DeviceScope[] = ['read', 'chat'];
type SocketOfLink = ConstructorParameters<typeof RPCLink>[0]['websocket'];

/** The last word of the Core to this phone, if there was one (L24 §5.5). */
const words = new WeakMap<Phone, string>();
export const lastWord = (phone: Phone): string | undefined => words.get(phone);

/**
 * The API client of the phone's app, whose messages go through the encrypted channel. The client of
 * oRPC throws on a text that is not one of its own, so the app takes the last word out before.
 */
export function clientOver(phone: Phone): KodaClient {
  const target = new EventTarget();
  void (async () => {
    try {
      for (;;) {
        const data = await phone.hear();
        // Not every text of oRPC is JSON as a whole.
        if (data.startsWith('{"refused":') && RefusedTextSchema.parse(JSON.parse(data)))
          words.set(phone, data);
        else target.dispatchEvent(new MessageEvent('message', { data }));
      }
    } catch {
      target.dispatchEvent(new Event('close'));
    }
  })();
  const socket = Object.assign(target, {
    readyState: WebSocket.OPEN as number,
    send: (text: string) => phone.say(text),
  });
  void phone.ended.then(() => (socket.readyState = WebSocket.CLOSED));
  return createORPCClient(new RPCLink({ websocket: socket as unknown as SocketOfLink }));
}

export async function remoteOf(t: Desktop) {
  const port = await freePort();
  await t.client.remote.configure({ port });
  const { value: status } = await t.client.remote.enable({});
  expect(status.state).toBe('listening');
  return devicesAt(t, { port, origin: status.urls[0] ?? '' });
}

/** The phones of this Core at the address that it listens on, or at its relay. */
export function devicesAt(
  t: Desktop,
  {
    hostId,
    ...at
  }: Pick<PhoneOptions, 'port' | 'origin' | 'ca'> & {
    /** The room of this host. */
    hostId?: `hst_${string}`;
  },
) {
  const { port, origin } = at;

  /** What the phone reads from the code on the desktop. */
  async function code(scopes: DeviceScope[] = DEFAULTS) {
    const { value } = await t.client.remote.pairing.start({
      ...{ scopes, ...(hostId ? { hostId } : {}) },
    });
    const parts = new URLSearchParams(new URL(value.url).hash.slice(1));
    return {
      pairingId: value.pairingId,
      token: parts.get('t') ?? '',
      coreKey: Uint8Array.from(Buffer.from(parts.get('k') ?? '', 'base64url')),
    };
  }
  let coreKey: Uint8Array | undefined;
  const options = (key: KeyPair): PhoneOptions => {
    if (!coreKey) throw new Error('no code was read yet');
    return { ...at, key, coreKey };
  };
  async function open(key: KeyPair) {
    const phone = await connected(options(key));
    onTestFinished(() => phone.ws.terminate());
    return { phone, client: clientOver(phone) };
  }

  const approve = async (pairingId: `pai_${string}`, scopes: DeviceScope[] = DEFAULTS) => {
    const { deviceLifetimeDays: expiresInDays } = await t.client.remote.status({});
    const input = { pairingId, sasConfirmed: true as const, scopes, expiresInDays } as const;
    return (await t.client.remote.pairing.approve(input)).value;
  };

  /** As the two screens do it: read the code, claim, compare the digits, say yes. */
  async function pair(
    scopes: DeviceScope[] = DEFAULTS,
    key: KeyPair = newKeyPair(random),
    /** What the phone does while the person compares the digits. */
    claimed: (
      client: KodaClient,
      phone: Phone,
      pairingId: `pai_${string}`,
    ) => Promise<unknown> = () => Promise.resolve(),
  ) {
    const read = await code(scopes);
    coreKey = read.coreKey;
    const { phone, client } = await open(key);
    const claim = (
      await client.remote.pairing.claim({ token: read.token, name: 'Phone', platform: 'ios' })
    ).value;
    expect(claim.sas).toBe(sasOf(phone.transport.handshakeHash));
    await claimed(client, phone, read.pairingId);
    const device = await approve(read.pairingId, scopes);
    phone.ws.terminate();
    await phone.ended;
    return { id: device.id, key, device };
  }
  async function device(scopes?: DeviceScope[]) {
    const paired = await pair(scopes);
    return { ...paired, ...(await open(paired.key)) };
  }
  return { port, origin, code, options, open, approve, pair, device };
}

export const forbidden = (reason: string) => ({
  code: 'rpc.forbidden',
  messageRef: { params: { reason } },
});
export { POLL };
