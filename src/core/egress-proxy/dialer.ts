import { lookup } from 'node:dns/promises';
// eslint-disable-next-line no-restricted-imports -- the egress proxy dials allowed hosts for sandboxed commands (L09 §5.11); NETWORK_FILES does not list core/egress-proxy yet (requested from the coordinator)
import { BlockList, connect, isIP, type Socket } from 'node:net';
import type { EgressDialer } from './ports';

/**
 * The upstream side of an allowed connection. The host is on a list by name, but whoever controls
 * its DNS controls what it resolves to, so every A/AAAA answer is checked and the connection is
 * pinned to a checked address: loopback (Koda's own ports), unspecified, link-local, multicast
 * and the cloud metadata addresses are refused (the L03 SSRF rule, applied to shell egress).
 */

const DENIED = new BlockList();
DENIED.addSubnet('127.0.0.0', 8, 'ipv4');
DENIED.addSubnet('0.0.0.0', 8, 'ipv4');
DENIED.addSubnet('169.254.0.0', 16, 'ipv4');
DENIED.addSubnet('224.0.0.0', 4, 'ipv4');
DENIED.addAddress('255.255.255.255', 'ipv4');
DENIED.addAddress('100.100.100.200', 'ipv4');
DENIED.addAddress('168.63.129.16', 'ipv4');
DENIED.addAddress('::1', 'ipv6');
DENIED.addAddress('::', 'ipv6');
DENIED.addSubnet('fe80::', 10, 'ipv6');
DENIED.addSubnet('ff00::', 8, 'ipv6');
DENIED.addSubnet('fd00:ec2::', 32, 'ipv6');
DENIED.addSubnet('::ffff:127.0.0.0', 104, 'ipv6');
DENIED.addSubnet('::ffff:169.254.0.0', 112, 'ipv6');

export function isDeniedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  return DENIED.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export class DeniedAddressError extends Error {
  constructor() {
    super('resolved to a denied address');
    this.name = 'DeniedAddressError';
  }
}

export function createDialer(): EgressDialer {
  return {
    async connect(host, port) {
      const answers = isIP(host)
        ? [{ address: host }]
        : await lookup(host, { all: true, verbatim: true });
      if (answers.length === 0 || answers.some((a) => isDeniedAddress(a.address))) {
        throw new DeniedAddressError();
      }
      const address = answers[0]?.address ?? host;
      return new Promise<Socket>((resolve, reject) => {
        const socket = connect({ host: address, port });
        socket.once('connect', () => resolve(socket));
        socket.once('error', reject);
      });
    },
  };
}
