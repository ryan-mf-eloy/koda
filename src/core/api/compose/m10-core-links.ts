import { createHash, randomBytes } from 'node:crypto';
import * as z from 'zod';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import {
  createCoreLinks,
  createSyncRows,
  greet,
  type HostDriver,
  type HomeServices,
  type HostRow,
  type HostRows,
  type InstallHost,
} from '../../hosts';
import { KodaError, type KodaErrorCode } from '../../kernel';
import { compatibilityOf } from '../../link';
import type { Secrets } from '../../secrets';
import type { HostUse } from './m10-host-use';
import { servesWork } from './m10-host-use';
import type { Kernel } from './types';

/** The links with the Cores that Koda runs on hosts (L24b §4.4, §5.12 to §5.14). */

/** What both sides know and neither sends: the hash of the token (L24b §5.13). */
const linkKeyOf = (token: string): Uint8Array =>
  createHash('sha256').update(token, 'utf8').digest();

const Hours = z.int().min(1).max(168).catch(24);
const Days = z.int().min(1).max(30).catch(7);

/** Only a Core that is there, in a version that this desktop put there. */
const hasCore = (row: HostRow | undefined): row is HostRow =>
  servesWork(row) &&
  row?.mode === 'remote-core' &&
  row.core_version !== null &&
  !['none', 'installing', 'install_failed'].includes(row.core_state);

/** Nobody listens there, or the SSH server does not lead there. */
const NOT_THERE = new Set<string | undefined>(['host.unreachable', 'host.forwarding_denied']);

const socketOf = ({ home, namespace }: HostDriver) => ({
  socketPath: `${home}/.koda/n/${namespace}/run/core.sock`,
});

/** The installer works on a platform that it has a build for. */
function installable({ target, namespace, script, upload }: HostDriver): InstallHost {
  if (target === null) throw new KodaError('host.unsupported_platform');
  return { target, namespace, script, upload };
}

export function buildCoreLinks(
  k: Kernel,
  deps: {
    use: HostUse;
    links: Parameters<typeof createCoreLinks>[0]['links'];
    rows: HostRows;
    secrets: Pick<Secrets, 'store' | 'vault'>;
  },
) {
  const { use, links, rows, secrets } = deps;
  const { find } = rows;
  const logger = k.logger.child({ module: 'core-link' });
  const sync = createSyncRows(k.db);
  /** The first probe says whether the host forwards sockets. Until then one is tried. */
  const sockets = (hostId: string) => find(hostId)?.capabilities?.forwards.streamLocal !== false;
  const homes: ((hostId: string) => HomeServices)[] = [];
  const number = (key: string, schema: typeof Hours) => schema.parse(k.settings.get(key as never));

  const service = createCoreLinks({
    ...{ clock: k.clock, logger, links },
    random: () => randomBytes(4).readUInt32LE() / 2 ** 32,
    meta: {
      contractMajor: compatibilityOf(CONTRACT_VERSION),
      schemaVersion: k.opened.schemaHead ?? '',
    },
    hasCore: (hostId) => hasCore(find(hostId)),
    key(hostId) {
      const secret = find(hostId)?.core_link_token_secret;
      return secret ? linkKeyOf(secrets.store.resolve(`secret://${secret}`)) : undefined;
    },
    async dial(ssh, signal) {
      const driver = await use.drivers.of(ssh.hostId).driver(signal);
      if (sockets(ssh.hostId)) {
        try {
          return await ssh.dial(socketOf(driver), signal);
        } catch (error) {
          if (!NOT_THERE.has(codeOf(error))) throw error;
        }
      }
      const port = await use.installer.corePort(installable(driver), signal);
      if (port === undefined) throw new KodaError('host.unreachable');
      return ssh.dial({ host: '127.0.0.1', port }, signal);
    },
    async start(ssh, signal) {
      const row = find(ssh.hostId);
      if (!hasCore(row) || row.core_version === null) throw new KodaError('host.core_down');
      const { core_version: version } = row;
      const driver = await use.drivers.of(ssh.hostId).driver(signal);
      const host = installable(driver);
      const start = (loopback: boolean) =>
        use.installer.startCore(host, version, { signal, loopback });
      if (!sockets(row.id)) return start(true);
      await start(false);
      // It listens now. An SSH server that forwards no sockets says the same as for one that nobody
      // listens on, so this is the first moment that tells them apart.
      try {
        (await ssh.dial(socketOf(driver), signal)).destroy();
      } catch (error) {
        if (!NOT_THERE.has(codeOf(error))) throw error;
        await use.installer.stopCore(host, signal);
        await start(true);
      }
    },
    home: (hostId) => Object.assign({}, ...homes.map((part) => part(hostId))) as HomeServices,
    hello: (session, renewed) =>
      greet(
        {
          ...{ db: k.db, clock: k.clock, sync },
          desktopVersion: k.opened.appVersion,
          settings: () => ({
            maxOfflineHours: number('hosts.maxOfflineHours', Hours),
            idleExitHours: number('hosts.coreIdleExitHours', Hours),
            closedSessionDays: number('hosts.sessionRetentionDays', Days),
          }),
        },
        session,
        renewed,
      ),
    onFrozen: ({ hostId, contractVersion }, why) =>
      logger.warn('the Core of a host has another version', { hostId, contractVersion, why }),
    onRefused: (hostId) =>
      void k.db.write((tx) =>
        k.events.append(tx, {
          name: 'host.link_auth_failed',
          principal: 'system',
          audit: true,
          payload: { hostId, side: 'host' },
          entityKind: 'host',
          entityId: hostId,
        }),
      ),
  });
  k.bus.on('core.stopping', secrets.vault.onUnlocked(service.nudge));
  return {
    ...service,
    sync,
    /** A new token for the link. Gives what `data/link.key` of the host has to hold. */
    issueKey(hostId: string): Uint8Array {
      const row = rows.find(hostId);
      if (!row) throw new KodaError('host.not_found');
      const token = randomBytes(32).toString('base64url');
      const known = { id: row.id, name: row.name, token: row.core_link_token_secret };
      const ref = secrets.store.setLinkToken(known, token);
      k.db.write((tx) =>
        rows.update(tx, hostId, { core_link_token_secret: ref.slice('secret://'.length) }),
      );
      return linkKeyOf(token);
    },
    /** What a host may ask of this desktop (`home.*`), from the area that owns each part. */
    serveHome: (part: (hostId: string) => HomeServices) => void homes.push(part),
  };
}
export type CoreLinksArea = ReturnType<typeof buildCoreLinks>;

const codeOf = (error: unknown): KodaErrorCode | undefined =>
  error instanceof KodaError ? error.code : undefined;
