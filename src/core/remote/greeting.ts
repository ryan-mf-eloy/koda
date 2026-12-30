import { NoiseError, Responder, type KeyPair, type RandomBytes, type Transport } from '@koda/noise';
import { createTokenBucket, type Clock } from '../kernel';
import { CLOSE } from './close-codes';
import type { ProvenPeer } from './pairing';
import type { RemoteLink } from './ports';

/**
 * From a stranger to a channel (L24 §4.4, §5.5).
 *
 * A recorded first message is as good as a new one, so it shows a key but not that its owner is
 * there. The owner is known when the first encrypted message arrives (R4614). Until then the
 * connection stays a stranger: it has no place among the devices, no API and only five seconds.
 */

export const STRANGER_MS = 5_000;
/** Bytes that wait for a device that reads too slowly. Above it the device has to come back. */
export const WAITING_BYTES = 16 * 1024 * 1024;
/** What a phone without a device row may say in one text: a biometric key is the largest. */
const PAIRING_TEXT = 256 * 1024;
const INBOUND = { perSecond: 50, burst: 200 };

export type Admission =
  | { as: 'device'; deviceId: string }
  /** `claimed`: the phone that waits for the answer. The others may only claim. */
  | { as: 'pairing'; claimed: boolean }
  | { refused: 'unknown' | 'expired' | 'revoked' };

export interface Wire {
  /** False when the text is too large. Closes the connection of a peer that does not read. */
  send(text: Uint8Array): boolean;
  close(code: number, reason?: string): void;
  /** The phone claimed the pairing, so its time as a stranger ends. */
  known(): void;
}
export interface OpenChannel {
  receive(text: Uint8Array): void;
  /** Once, whoever ended it. */
  closed(code: number | null): void;
}
export interface GreetingDeps {
  clock: Clock;
  random: RandomBytes;
  keys: KeyPair;
  hello: { coreBuildId: string; contractVersion: string };
  admit(key: Uint8Array, source: string | null): Admission;
  failed(source: string | null, reason: string): void;
  /** A fault of Koda. The peer is closed, the Core goes on. */
  broke(error: unknown): void;
  /** The peer is there. Returns the channel, or the code to close with. */
  open(
    who: Exclude<Admission, { refused: unknown }>,
    peer: ProvenPeer,
    wire: Wire,
    link: RemoteLink,
  ): OpenChannel | number;
}

const PROLOGUE = 'koda-remote-v1';
export const prologueOf = (origin: string) => Buffer.from(PROLOGUE + origin, 'utf8');

export function greet(link: RemoteLink, deps: GreetingDeps): void {
  const { clock } = deps;
  const left = Math.max(0, link.openedAt + STRANGER_MS - clock.now());
  const cancel = clock.setTimer(left, () => end(CLOSE.auth));
  const bucket = createTokenBucket(clock, INBOUND);
  let ended = false;
  let transport: Transport | undefined;
  let key: Uint8Array | undefined;
  let channel: OpenChannel | undefined;

  function finish(code: number | null): void {
    if (ended) return;
    ended = true;
    cancel();
    transport?.wipe();
    channel?.closed(code);
  }
  function end(code: number, reason?: string): void {
    if (ended) return;
    link.close(code, reason);
    finish(code);
  }
  function fail(why: string, reason?: string): void {
    if (ended) return;
    deps.failed(link.source, why);
    end(CLOSE.auth, reason);
  }
  /** Only who has the key of the row hears why it does not count any more. */
  const refuse = (why: 'unknown' | 'expired' | 'revoked') =>
    fail(why, why === 'unknown' ? undefined : why);

  const wire: Wire = {
    close: end,
    known,
    send(text) {
      if (ended || !transport) return true;
      let messages: Uint8Array[];
      try {
        messages = transport.send(text);
      } catch (error) {
        if (error instanceof NoiseError && error.reason === 'size') return false;
        throw error;
      }
      for (const message of messages) link.send(message);
      if (link.bufferedAmount > WAITING_BYTES) end(CLOSE.slow);
      return true;
    },
  };

  function hello(message: Uint8Array): void {
    const responder = new Responder({
      prologue: prologueOf(link.origin),
      staticKey: deps.keys,
      random: deps.random,
    });
    const { remotePublicKey } = responder.read(message);
    const who = deps.admit(remotePublicKey, link.source);
    if ('refused' in who && who.refused === 'unknown') return refuse('unknown');
    const answer = responder.write(
      Buffer.from(
        JSON.stringify({
          ...deps.hello,
          ...('refused' in who ? { refused: who.refused } : {}),
        }),
        'utf8',
      ),
    );
    if ('refused' in who) {
      // A relay hands on no reason of a close, so the last message has it too.
      link.send(answer.message);
      answer.transport.wipe();
      return refuse(who.refused);
    }
    key = remotePublicKey;
    transport = answer.transport;
    if (who.as === 'pairing') transport.limit({ textBytes: PAIRING_TEXT });
    link.send(answer.message);
  }
  /** The peer sent something that only the owner of the key can send. */
  function proven(at: Transport, publicKey: Uint8Array): void {
    // The answer of before is old: the user may have removed the device in between.
    const who = deps.admit(publicKey, link.source);
    if ('refused' in who) return refuse(who.refused);
    const peer = { key: publicKey, handshakeHash: at.handshakeHash, source: link.source };
    const opened = deps.open(who, peer, wire, link);
    if (typeof opened === 'number') return end(opened);
    channel = opened;
    if (who.as === 'device' || who.claimed) known();
  }
  function known(): void {
    cancel();
    link.verified?.();
  }

  link.onClose(() => finish(null));
  link.onMessage((message) => {
    if (ended) return;
    if (bucket('') !== null) return end(CLOSE.tooMany);
    try {
      if (!transport || !key) return hello(message);
      const text = transport.receive(message);
      if (!channel) proven(transport, key);
      if (text && !ended) channel?.receive(text);
    } catch (error) {
      if (!(error instanceof NoiseError)) {
        deps.broke(error);
        end(CLOSE.again);
      } else if (channel) end(error.reason === 'size' ? CLOSE.tooLarge : CLOSE.auth);
      else fail('handshake');
    }
  });
}
