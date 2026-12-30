import { BlockList, isIP } from 'node:net';

/** Where a connection comes from (L24 §5.7). `null`: nobody knows, so nothing is counted. */

/** Every device at the relay has this source. The relay says no address, and nobody could check it. */
export const RELAY_SOURCE = 'relay';

const LINK_LOCAL = new BlockList();
LINK_LOCAL.addSubnet('fe80::', 10, 'ipv6');

/** An IPv4 address in its IPv6 form is the same peer. */
const plain = (address: string) => /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1] ?? address;

export function isLoopback(address: string | undefined): boolean {
  if (address === undefined) return false;
  const peer = plain(address);
  return peer === '::1' || (isIP(peer) === 4 && peer.startsWith('127.'));
}

/** The first 64 bits: one machine owns the rest and could take another address for each attempt. */
function network(address: string): string {
  const [head = '', tail] = address.toLowerCase().split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const after = tail ? tail.split(':') : [];
    while (groups.length + after.length < 8) groups.push('0');
    groups.push(...after);
  }
  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}

function named(address: string): string {
  const peer = plain(address.replace(/%.*$/, ''));
  if (isIP(peer) !== 6 || LINK_LOCAL.check(peer, 'ipv6')) return peer.toLowerCase();
  return network(peer);
}

/**
 * `header` is what the tunnel says about its client, and counts only when the tunnel itself (a
 * loopback peer) says it. Of a list the last one is the word of the tunnel; the client wrote the
 * others. A value that is no address is one source of its own.
 */
export function sourceOf(
  peer: string | undefined,
  header: { configured: boolean; value: string | undefined },
): string | null {
  if (peer === undefined) return null;
  if (!isLoopback(peer)) return named(peer);
  if (!header.configured) return null;
  const value = header.value?.split(',').at(-1)?.trim();
  if (!value) return null;
  return isIP(value) ? named(value) : /^[\w.:-]{1,64}$/.test(value) ? value : 'invalid';
}
