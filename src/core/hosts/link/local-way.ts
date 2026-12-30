import { KodaError, isKodaError } from '../../kernel';
import { localWayName } from '../../link';
import { q } from '../install/shell';
import type { HostDriver, HostLink } from '../ports';
import { toLocalPort } from '../ssh/local-port';

/**
 * Leads the Core of a host to one model server of this computer (L24b §5.15). It is a socket in the
 * folder of that Core, so no other user of the host gets to it. Where the SSH server forwards no
 * sockets it is a port, and the host finds its number in a file.
 */
export interface LocalWay {
  close(): Promise<void>;
}

export type WayHost = Pick<HostDriver, 'home' | 'namespace' | 'script'>;

const SCRIPT_MS = 30_000;
const PATH_BYTES = 104;

function serverOf(origin: string): { host: string; port: number } {
  const { hostname, port, protocol } = new URL(origin);
  return {
    host: hostname.replace(/^\[(.*)\]$/, '$1'),
    port: Number(port) || (protocol === 'https:' ? 443 : 80),
  };
}

export async function openLocalWay(
  link: Pick<HostLink, 'listen'>,
  host: WayHost,
  origin: string,
  signal: AbortSignal,
): Promise<LocalWay> {
  const at = `${host.home}/.koda/n/${host.namespace}/run/${localWayName(origin)}`;
  const socketPath = `${at}.sock`;
  const server = serverOf(origin);
  const accept: Parameters<HostLink['listen']>[1] = (stream) =>
    toLocalPort(server.port, stream, server.host);
  const run = async (text: string, until: AbortSignal) => {
    const { code } = await host.script(text, { timeoutMs: SCRIPT_MS, signal: until });
    if (code !== 0) throw new KodaError('host.unreachable', { detail: 'the folder of its Core' });
  };
  // A link that broke leaves its socket behind, and nobody can listen there again.
  const clear = `rm -f -- ${q(socketPath)} ${q(`${at}.port`)}\n`;
  await run(clear, signal);

  async function onSocket() {
    if (Buffer.byteLength(socketPath) >= PATH_BYTES) return undefined;
    try {
      return await link.listen({ socketPath }, accept);
    } catch (error) {
      if (isKodaError(error) && error.code === 'host.forwarding_denied') return undefined;
      throw error;
    }
  }
  async function onPort() {
    const listener = await link.listen({ port: 0 }, accept);
    const file = q(`${at}.port`);
    await run(
      `umask 077; printf '%s\\n' ${String(listener.port)} > ${file}.new && mv -f -- ${file}.new ${file}\n`,
      signal,
    );
    return listener;
  }
  const listener = (await onSocket()) ?? (await onPort());
  return {
    async close() {
      await listener.close().catch(() => undefined);
      // The host may be away. The next way with this name begins with the same.
      await run(clear, new AbortController().signal).catch(() => undefined);
    },
  };
}
