import { randomBytes, randomInt } from 'node:crypto';
import type { Principal } from '@koda/contracts/principal';
import type { WipeStepResult } from '@koda/contracts/entities/storage';
import type { Hello, SystemInfo } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import {
  CORE_VERSION,
  asKodaError,
  createEventBus,
  dataDirLayout,
  ensureDataDir,
  toIso,
  type Clock,
  type CoreConfig,
  type EventBus,
  type IdGenerator,
  type KernelEvents,
  type Logger,
} from '../kernel';
import {
  MIGRATIONS,
  acquireDataDirLock,
  createChangeFeed,
  createEventStore,
  createKernelMeta,
  createSettingsRepository,
  defaultFreeDiskBytes,
  openDb,
  runMigrations,
  type ChangeFeed,
  type DataDirLock,
  type Db,
  type Migration,
  type SettingsRepository,
} from '../db';
import {
  applyPendingReplacement,
  createStorage,
  storageLayout,
  storageSettings,
  type StorageDeps,
} from '../storage';
import { createBoot } from './boot';
import { noHostBridge, withDefaultGuards } from './port-defaults';
import type { GitConfig, HostBridge, KeyWrapper, OsUser, RpcGuards } from './ports';
import { createRouter, type KodaRouter, type ModuleFacades } from './router';
import { capabilitiesOf, servedProcedures } from './routes/shared';

/** Ports the host injects (L00 §3): everything with side effects outside the data dir. */
export interface CorePorts {
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  runtime: { platform: string; node: string; electron?: string };
  freeDiskBytes?: (dir: string) => number | undefined;
  /** Defaults to the migrations embedded in this binary. */
  migrations?: readonly Migration[];
  /** Core → main calls (L01 §3.6). Absent = headless: `noHostBridge` (`core.no_host`). */
  hostBridge?: HostBridge;
  /** Vault data-key wrap (L03 §5.1). Absent until P2 wires the bridge-backed one. */
  keyWrapper?: KeyWrapper;
  /** Profile creation (L26 §5.3). Absent until P5 wires the `git` reader. */
  gitConfig?: GitConfig;
  osUser: OsUser;
}

/**
 * What tests (and, until each module lands in `compose`, nothing else) inject: module facades
 * replacing the stubs, and RPC guards replacing the M1 defaults.
 */
export interface CoreOverrides {
  facades?: Partial<ModuleFacades>;
  guards?: Partial<RpcGuards>;
  /** P3: storage ports of modules not composed yet (path grants, wipe participants, restart). */
  storage?: Partial<
    Pick<
      StorageDeps,
      'paths' | 'secrets' | 'participants' | 'sanitizers' | 'projections' | 'restart' | 'fault'
    > & { osTmpDir: string }
  >;
}

export interface Core {
  readonly config: CoreConfig;
  readonly router: KodaRouter;
  readonly bus: EventBus<KernelEvents>;
  readonly feed: ChangeFeed;
  readonly settings: SettingsRepository;
  readonly ports: CorePorts;
  readonly guards: RpcGuards;
  info(): SystemInfo;
  hello(principal: Principal): Hello;
  /** Clean shutdown (L01 §4.2 `closing`): marks a clean stop, checkpoints, closes, unlocks. */
  close(): void;
}

/**
 * Boots a Core from injected ports (L01 §5.2 steps 2–9): lock the data dir, open and migrate the
 * database, record the boot, wire the modules and the router. Throws a `KodaError`; anything
 * acquired before the failure is released.
 */
export function openCore(
  config: CoreConfig,
  ports: CorePorts,
  overrides: CoreOverrides = {},
): Core {
  const { clock, logger } = ports;
  const appVersion = config.appVersion ?? CORE_VERSION;
  const layout = dataDirLayout(config.dataDir);
  ensureDataDir(layout);

  let lock: DataDirLock | undefined;
  let db: Db | undefined;
  try {
    lock = acquireDataDirLock(layout, {
      pid: process.pid,
      startedAt: toIso(clock.now()),
      kind: config.flavour,
      coreVersion: appVersion,
    });
    // P3 (L02 §4.4, §5.11): finish a committed replacement or wipe before the database opens.
    const wiped = applyPendingReplacement(storageLayout(layout.root));
    db = openDb(layout.db, { clock, logger });
    const migrated = runMigrations(db, {
      migrations: ports.migrations ?? MIGRATIONS,
      appVersion,
      clock,
      logger,
      backupDir: layout.preMigrateBackups,
      dbFile: layout.db,
      ...(ports.freeDiskBytes ? { freeDiskBytes: ports.freeDiskBytes } : {}),
    });
    const opened = { appVersion, layout, lock, db, schemaHead: migrated.head, wiped };
    return compose(config, ports, overrides, opened);
  } catch (error) {
    db?.close();
    lock?.release();
    throw asKodaError(error);
  }
}

interface Opened {
  appVersion: string;
  layout: ReturnType<typeof dataDirLayout>;
  lock: DataDirLock;
  db: Db;
  schemaHead: string | null;
  wiped: WipeStepResult[] | undefined;
}

function compose(
  config: CoreConfig,
  ports: CorePorts,
  overrides: CoreOverrides,
  opened: Opened,
): Core {
  const { clock, ids, logger } = ports;
  const { db, lock, layout, appVersion, schemaHead } = opened;
  const bus = createEventBus<KernelEvents>((error, name) =>
    logger.error('event handler failed', { event: String(name), error }),
  );
  const meta = createKernelMeta({ db, clock });
  const events = createEventStore({ db, clock, ids });
  const feed = createChangeFeed({ db, clock, bus });
  const settings = createSettingsRepository({ db, feed, clock });

  const previousShutdown = meta.get('boot.lastShutdown') ?? 'none';
  const instanceId = db.write((tx) => {
    const existing = meta.get('instance.id');
    const id = typeof existing === 'string' ? existing : ids.ulid();
    meta.set(tx, 'instance.id', id);
    meta.set(tx, 'boot.lastShutdown', 'running');
    meta.set(tx, 'boot.count', Number(meta.get('boot.count') ?? 0) + 1);
    if (schemaHead) meta.set(tx, 'schema.head', schemaHead);
    events.append(tx, {
      name: 'core.started',
      principal: 'system',
      payload: { coreVersion: appVersion, safeMode: config.safeMode, previousShutdown },
    });
    return id;
  });
  if (previousShutdown === 'running') logger.warn('previous shutdown was not clean');
  logger.info('core opened', { flavour: config.flavour, coreEpoch: config.coreEpoch, schemaHead });

  const info = (): SystemInfo => ({
    coreVersion: appVersion,
    contractVersion: CONTRACT_VERSION,
    dataDir: layout.root,
    schemaHead,
    platform: ports.runtime.platform,
    node: ports.runtime.node,
    ...(ports.runtime.electron ? { electron: ports.runtime.electron } : {}),
    safeMode: config.safeMode,
  });

  // Filled once the router exists: only procedures with a real handler are advertised.
  let capabilities: string[] = [];
  const hello = (principal: Principal): Hello => ({
    contractVersion: CONTRACT_VERSION,
    coreVersion: appVersion,
    instanceId,
    coreEpoch: config.coreEpoch,
    changeSeqHead: feed.head(),
    capabilities: [...capabilities],
    safeMode: config.safeMode,
    principal,
  });

  // --- P3 storage block (M1 breakdown §2.5 step 7) -------------------------------------------
  const storageOverrides = overrides.storage ?? {};
  const storage = createStorage({
    db,
    feed,
    meta,
    events,
    clock,
    ids,
    logger,
    random: () => randomInt(0x100000000) / 0x100000000,
    randomToken: () => randomBytes(16).toString('base64url'),
    dataDir: layout.root,
    appVersion,
    migrations: ports.migrations ?? MIGRATIONS,
    freeDiskBytes: ports.freeDiskBytes ?? defaultFreeDiskBytes,
    bridge: ports.hostBridge ?? noHostBridge,
    settings: storageSettings(settings, async () => (await ports.osUser.info()).homeDir),
    restart: storageOverrides.restart ?? {
      request: (reason) => logger.warn('core restart requested', { reason }),
    },
    ...storageOverrides,
  });
  storage.boot({ wiped: opened.wiped, uncleanShutdown: previousShutdown === 'running' });
  storage.start();
  bus.on('core.stopping', () => storage.stop());
  // --- end P3 storage block --------------------------------------------------------------------

  // Module blocks (M1 breakdown §2.5) replace these `undefined`s as each package lands.
  const facades: ModuleFacades = {
    secrets: overrides.facades?.secrets,
    storage: overrides.facades?.storage ?? storage.service,
    agents: overrides.facades?.agents,
    settings: overrides.facades?.settings,
    conversations: overrides.facades?.conversations,
    search: overrides.facades?.search,
  };
  const boot = createBoot({
    hello,
    platform: ports.runtime.platform,
    osUser: ports.osUser,
    ...facades,
  });
  const router = createRouter({ system: { clock, bus, feed, info, hello, boot }, ...facades });
  capabilities = capabilitiesOf(servedProcedures(router));
  const guards = withDefaultGuards({ disk: storage.diskGuard, ...overrides.guards });

  let closed = false;
  return {
    config,
    router,
    bus,
    feed,
    settings,
    ports,
    guards,
    info,
    hello,
    close() {
      if (closed) return;
      closed = true;
      bus.emit('core.stopping', { reason: 'close' });
      try {
        db.write((tx) => meta.set(tx, 'boot.lastShutdown', 'clean'));
        db.conn.pragma('wal_checkpoint(TRUNCATE)');
      } finally {
        db.close();
        lock.release();
      }
    },
  };
}
