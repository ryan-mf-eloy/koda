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
  createAgents,
  noConversations,
  noGrants,
  noRuns,
  noSkills,
  noTrustedFolders,
  nodeAgentFs,
  settingsOverDb,
  unknownModels,
} from '../agents';
import { createConversations, emptyAgentDirectory, noJobs } from '../engine';
import { createInbox } from '../inbox';
import { createSearch } from '../search';
import {
  NO_ACTIVE_RUNS,
  NO_AGENTS,
  NO_CONVERSATIONS,
  createGitConfig,
  createSettings,
  localBuildInfo,
  withFullName,
} from '../settings';
import {
  applyPendingReplacement,
  createStorage,
  storageLayout,
  storageSettings,
  type StorageDeps,
} from '../storage';
import { bridgeKeyWrapper, createRedactor, createSecrets, redactingLogger } from '../secrets';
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

  // ── P2 secrets (L03 M1) ────────────────────────────────────────────────────────────────
  // The redactor is shared by the module and its logger: every value the vault learns is
  // masked in the lines `core/secrets` writes (L03 §5.6). Wiring it into the host logger for
  // every module is a kernel change (P1); see the P2 report.
  const redactor = createRedactor();
  const secrets = createSecrets({
    db,
    feed,
    events,
    meta,
    clock,
    ids,
    logger: redactingLogger(logger.child({ module: 'secrets' }), redactor),
    bridge: ports.hostBridge ?? noHostBridge,
    keyWrapper:
      ports.keyWrapper ?? (ports.hostBridge ? bridgeKeyWrapper(ports.hostBridge) : undefined),
    dataDir: layout.root,
    homeDir: async () => (await ports.osUser.info()).homeDir,
    platform: ports.runtime.platform,
    redactor,
  });
  // ── end P2 secrets ─────────────────────────────────────────────────────────────────────

  // --- P4 agents (L10) -------------------------------------------------------------------------
  // Ports of later packages are their M1 defaults until those packages wire theirs (§2.5 item 4).
  const agents = createAgents({
    db,
    feed,
    events,
    clock,
    ids,
    logger,
    dataDir: layout.root,
    fs: nodeAgentFs(() => ports.osUser.info().then((user) => user.homeDir)),
    settings: settingsOverDb({ db, feed, settings, clock }),
    conversations: noConversations,
    runs: noRuns,
    catalog: unknownModels,
    trust: noTrustedFolders,
    skills: noSkills,
    grants: noGrants,
  });
  agents.recover().catch((error: unknown) => logger.error('agents recovery failed', { error }));
  const agentGuards: Partial<RpcGuards> = { accessLoader: agents.accessLoader };
  // --- end P4 agents ---------------------------------------------------------------------------

  // --- P6 (L06 M1, L25 M1): conversations, search, inbox shell (breakdown §2.5 steps 5–6) ---
  const engine = createConversations({
    db,
    feed,
    events,
    clock,
    ids,
    directory: emptyAgentDirectory, // P4: the agents module's `AgentDirectory`
    jobs: noJobs, // P3: the durable `jobs` queue
    bus: { emit: (name, payload) => bus.emit(name, payload) },
  });
  const search = createSearch({
    db,
    feed,
    meta,
    clock,
    logger,
    onFeedAppended: (handler) => bus.on('feed.appended', handler),
  });
  search.register(engine.searchSource); // P4 registers the agents source here too
  search.start();
  const inbox = createInbox({ db, feed, clock, ids, bus });
  inbox.start();
  bus.on('core.stopping', () => {
    search.stop();
    inbox.stop();
  });
  // --- end P6 ---

  // ---- settings (package P5, L26) -------------------------------------------------------------
  const platform = ports.runtime.platform;
  const settingsModule = createSettings({
    db,
    feed,
    meta,
    clock,
    logger,
    emit: (name, payload) => bus.emit(name, payload),
    host: ports.hostBridge ?? noHostBridge,
    osUser: withFullName(ports.osUser, platform),
    gitConfig: ports.gitConfig ?? createGitConfig({ osUser: ports.osUser, platform }),
    platform,
    folders: { dataDir: layout.root, logsDir: layout.logs, crashDir: layout.crash },
    build: localBuildInfo({ ...ports.runtime, version: appVersion, schemaHead }),
    // TODO(coordinator): the agents (P4) and conversations (P6) ports, runs at M3.
    agents: NO_AGENTS,
    conversations: NO_CONVERSATIONS,
    activeRuns: NO_ACTIVE_RUNS,
  });
  // L30 §5.10.1: with a host, the UI-phase settings are read from main and imported once.
  if (ports.hostBridge) void settingsModule.importLegacyFromHost();
  // ---- end settings ----------------------------------------------------------------------------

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
    secrets: overrides.facades?.secrets ?? secrets.api,
    storage: overrides.facades?.storage ?? storage.service,
    agents: overrides.facades?.agents ?? agents.service,
    settings: overrides.facades?.settings ?? settingsModule,
    conversations: overrides.facades?.conversations ?? engine.service,
    search: overrides.facades?.search ?? { search, inbox },
  };
  const boot = createBoot({ hello, ...facades, settings: facades.settings ?? settingsModule });
  const router = createRouter({ system: { clock, bus, feed, info, hello, boot }, ...facades });
  capabilities = capabilitiesOf(servedProcedures(router));
  const guards = withDefaultGuards({
    ...agentGuards,
    disk: storage.diskGuard,
    ...overrides.guards,
  });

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
      secrets.close(); // P2: drops the data key from memory, stops the form sweep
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
