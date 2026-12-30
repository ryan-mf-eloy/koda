import { createHash } from 'node:crypto';
import type { RandomBytes } from '@koda/noise';
import type { RemoteSecrets } from '../ports';

/** The room of this Core on a relay (L24 §5.8). The key proves it, and only its hash is told. */

const KEY_BYTES = 32;

/** The key, made when an address of a relay is there for the first time. The vault must be open. */
export async function relayRoomKey(secrets: RemoteSecrets, random: RandomBytes): Promise<string> {
  const stored = secrets.read('relay_room_key');
  if (stored !== undefined) return stored;
  const key = Buffer.from(random(KEY_BYTES)).toString('base64url');
  await secrets.write('relay_room_key', key);
  return key;
}

/** The relay hashes the text of the key and not its bytes. */
export const roomIdOf = (roomKey: string): string =>
  createHash('sha256').update(roomKey).digest('base64url');

/** As a browser writes it: the phone reads its origin from its address bar. */
function baseOf(relayUrl: string): string {
  const { origin, pathname } = new URL(relayUrl);
  return origin + pathname.replace(/\/+$/, '');
}
/** What a phone opens, and what every handshake over this relay is bound to. */
export const roomOrigin = (relayUrl: string, roomId: string): string =>
  `${baseOf(relayUrl)}/r/${roomId}/`;
/** Where a vendor posts its webhooks (§5.8.1). */
export const webhookBase = (relayUrl: string, roomId: string): string =>
  `${baseOf(relayUrl)}/w/${roomId}`;
