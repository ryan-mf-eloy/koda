import { randomBytes, randomInt } from 'node:crypto';
import type { Activity, BootPhaseSchema } from '@koda/contracts/host-bridge';
import type { WipeStepResult } from '@koda/contracts/entities/storage';
import type { Principal } from '@koda/contracts/principal';
import type { Hello, SystemInfo } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import type * as z from 'zod';
import {
  CORE_VERSION,
  KodaError,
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
import { recordBoot } from './boot-record';
import { createIdempotencyStore } from './idempotency';
import { createLifecycle, type Lifecycle } from './lifecycle';
import { noHostBridge, passThroughGuards } from './port-defaults';
import type {
  BootRecovery,
  CoreHost,
  EventLoopMonitor,
  GitConfig,
  HostBridge,
  KeyWrapper,
  OsUser,
  ProcessStats,
  RpcGuards,
  StreamRegistry,
} from './ports';
import { createRateLimiter } from './rate-limit';
import { createRouter, type KodaRouter, type ModuleFacades } from './router';
import { capabilitiesOf, servedProcedures } from './routes/shared';
import { IDLE_ACTIVITY, createSystemFacade, realProcessStats } from './system-facade';

/** L01 §5.2 step 12: a boot that ran this long without a crash is stable. */
export const BOOT_STABLE_AFTER_MS = 60_000;

export type BootProgress = {
  phase: z.infer<typeof BootPhaseSchema>;
  step: number;
  of: number;
};

/** Ports the host injects (L00 §3): everything with side effects outside the data dir. */
export interface CorePorts {
  clock: Clock;
  ids: IdGenerator;
  logger: Logger;
  runtime: { platform: string; node: string; electron?: string; arch?: string };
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
  /** The supervisor side of the process (`system.leaveSafeMode`). Absent = headless. */
  host?: CoreHost;
  /** `boot.progress` to main (L01 §3.6, §5.2 step 5). Absent = nobody is waiting. */
  bootProgress?: (progress: BootProgress) => void;
  /** Event-loop delay of the Core thread (`system.health`, `system.v1.metrics`, `pong`). */
  eventLoop?: EventLoopMonitor;
  /** Defaults to this process's memory and CPU use. */
  processStats?: ProcessStats;
}

/**
 * What tests (and, until each module lands in `compose`, nothing else) inject: module facades
 * replacing the stubs, RPC guards replacing the real ones, and L06's boot recovery (M3).
 */
export interface CoreOverrides {
  facades?: Partial<ModuleFacades>;
  guards?: Partial<RpcGuards>;
  recovery?: BootRecovery;
  /** P3: storage ports of modules not composed yet (path grants, wipe participants, restart). */
  storage?: Partial<
    Pick<
      StorageDeps,
      'paths' | 'secrets' | 'participants' | 'sanitizers' | 'projections' | 'restart' | 'fault'
    > & { osTmpDir: string }
  >;
}

const abandonHooks = new WeakMap<Core, () => void>();

/**
 * Releases a Core's database and lock without the clean-shutdown mark, as process death does
 * (tests of crash recovery; not exported from `index.ts`).
 */
export function abandonCore(core: Core): void {
  abandonHooks.get(core)?.();
}

/** Facts about this boot (L01 §2, §5.2 step 6). */
export interface BootFacts {
  /** `boot.count` after this boot incremented it, as a decimal string (L06 stamps runs with it). */
  bootId: string;
  previousShutdown: 'clean' | 'running' | 'none';
  previousBootStable: boolean;
  /** When `openCore` started, on the Core clock. */
  startedAt: number;
}

export interface Core {
  readonly config: CoreConfig;
  /** The writer connection (module blocks and tests; RPC clients never see it). */
  readonly db: Db;
  readonly router: KodaRouter;
  readonly bus: EventBus<KernelEvents>;
  readonly feed: ChangeFeed;
  readonly settings: SettingsRepository;
  readonly ports: CorePorts;
  readonly guards: RpcGuards;
  readonly lifecycle: Lifecycle;
  readonly streams: StreamRegistry;
  readonly boot: BootFacts;
  info(): SystemInfo;
  hello(principal: Principal): Hello;
  activity(): Activity;
  /** `ready` was sent (L01 §5.2 step 11): starts the step-12 stability timer. */
  markReady(): void;
  /**
   * The drain of L01 §5.5 (`draining`): refuse new commands, end every stream, wait for work to
   * checkpoint (none exists before M3) within `deadlineMs - 3 000`, then `close()`.
   */
  drain(reason: CoreStopReason, deadlineMs: number): Promise<void>;
  /** Clean shutdown (L01 §4.2 `closing`): marks a clean stop, checkpoints, closes, unlocks. */
  close(): void;
}

export type CoreStopReason =
  'quit' | 'update' | 'restart' | 'os-shutdown' | 'signal' | 'parent-closed' | 'close';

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
  const startedAt = clock.now();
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
    const migrations = ports.migrations ?? MIGRATIONS;
    const pending = pendingMigrations(db, migrations);
    // Step 5 runs synchronously on this thread: one `boot.progress` when it starts (L01 §5.2).
    if (pending > 0) ports.bootProgress?.({ phase: 'migrate', step: 0, of: pending });
    const migrated = runMigrations(db, {
      migrations,
      appVersion,
      clock,
      logger,
      backupDir: layout.preMigrateBackups,
      dbFile: layout.db,
      ...(ports.freeDiskBytes ? { freeDiskBytes: ports.freeDiskBytes } : {}),
    });
    const opened = { appVersion, layout, lock, db, schemaHead: migrated.head, startedAt, wiped };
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
  startedAt: number;
  wiped: WipeStepResult[] | undefined;
}

/** Migrations not yet applied; every one on a new database. */
function pendingMigrations(db: Db, migrations: readonly Migration[]): number {
  try {
    const done = new Set(
      db.conn.prepare('select id from schema_migrations').pluck().all() as string[],
    );
    return migrations.filter((m) => !done.has(m.id)).length;
  } catch {
    return migrations.length;
  }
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

  const facts = recordBoot({
    db,
    meta,
    events,
    clock,
    ids,
    config,
    appVersion,
    schemaHead,
    opened,
  });
  const { instanceId, dataEpoch } = facts;
  if (facts.previousShutdown === 'running') logger.warn('previous shutdown was not clean');
  logger.info('core opened', {
    flavour: config.flavour,
    coreEpoch: config.coreEpoch,
    schemaHead,
    bootId: facts.bootId,
  });
  // Step 8: L06 recovery (M3); jobs recovery is L02's (P3).
  overrides.recovery?.recover({
    previousShutdown: facts.previousShutdown,
    previousBootStable: facts.previousBootStable,
    bootId: facts.bootId,
  });
  const buildId = config.buildId ?? 'dev';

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
    buildId,
    instanceId,
    dataEpoch,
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
    safeMode: config.safeMode,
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
  storage.boot({
    wiped: opened.wiped,
    uncleanShutdown: facts.previousShutdown === 'running',
    safeMode: config.safeMode,
  });
  storage.start({ safeMode: config.safeMode });
  bus.on('core.stopping', () => storage.stop());
  // --- end P3 storage block --------------------------------------------------------------------

  const facades: ModuleFacades = {
    secrets: overrides.facades?.secrets ?? secrets.api,
    storage: overrides.facades?.storage ?? storage.service,
    agents: overrides.facades?.agents ?? agents.service,
    settings: overrides.facades?.settings ?? settingsModule,
    conversations: overrides.facades?.conversations ?? engine.service,
    search: overrides.facades?.search ?? { search, inbox },
  };
  const boot = createBoot({ hello, ...facades, settings: facades.settings ?? settingsModule });
  const lifecycle = createLifecycle();
  const guards: RpcGuards = {
    ...passThroughGuards(),
    idempotency: createIdempotencyStore({
      db,
      clock,
      hmacKey: randomBytes(32),
      bootStartedAt: opened.startedAt,
    }),
    rateLimit: createRateLimiter(clock),
    ...agentGuards,
    disk: storage.diskGuard,
    ...overrides.guards,
  };
  const activity = (): Activity => IDLE_ACTIVITY;
  const system = createSystemFacade({
    clock,
    bus,
    feed,
    streams: guards.streams,
    lifecycle,
    dataDir: layout.root,
    safeMode: config.safeMode,
    coreVersion: appVersion,
    buildId,
    platform: ports.runtime.platform,
    arch: ports.runtime.arch ?? process.arch,
    startedAt: opened.startedAt,
    info,
    hello,
    boot,
    activity,
    host: ports.host,
    eventLoop: ports.eventLoop,
    processStats: ports.processStats ?? realProcessStats,
    freeDiskBytes: ports.freeDiskBytes,
  });
  const router = createRouter({ system, ...facades });
  capabilities = capabilitiesOf(servedProcedures(router));

  let closed = false;
  let cancelStable: (() => void) | undefined;
  const close = (): void => {
    if (closed) return;
    closed = true;
    cancelStable?.();
    lifecycle.close();
    guards.streams.closeAll(new KodaError('core.shutting_down'));
    bus.emit('core.stopping', { reason: 'close' });
    secrets.close(); // P2: drops the data key from memory, stops the form sweep
    try {
      db.write((tx) => meta.set(tx, 'boot.lastShutdown', 'clean'));
      db.conn.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      db.close();
      lock.release();
    }
  };
  const core: Core = {
    config,
    db,
    router,
    bus,
    feed,
    settings,
    ports,
    guards,
    lifecycle,
    streams: guards.streams,
    boot: {
      bootId: facts.bootId,
      previousShutdown: facts.previousShutdown,
      previousBootStable: facts.previousBootStable,
      startedAt: opened.startedAt,
    },
    info,
    hello,
    activity,
    markReady() {
      if (closed || cancelStable) return;
      lifecycle.ready();
      cancelStable = clock.setTimer(BOOT_STABLE_AFTER_MS, () => {
        if (closed) return;
        try {
          db.write((tx) => meta.set(tx, 'boot.stable', true));
        } catch (error) {
          logger.error('boot.stable not recorded', { error });
        }
      });
    },
    async drain(reason, deadlineMs) {
      if (closed) return;
      if (lifecycle.drain()) {
        logger.info('core draining', { reason, deadlineMs });
        try {
          db.write((tx) =>
            events.append(tx, { name: 'core.stopping', principal: 'system', payload: { reason } }),
          );
        } catch (error) {
          logger.error('core.stopping not recorded', { error });
        }
        guards.streams.closeAll(new KodaError('core.shutting_down'));
        // Runs and child processes arrive in M3 (L06): nothing to checkpoint or reap yet.
        await Promise.resolve();
      }
      close();
    },
    close,
  };
  abandonHooks.set(core, () => {
    if (closed) return;
    closed = true;
    cancelStable?.();
    guards.streams.closeAll();
    // A dead process has no timers left: module timers stop, but nothing is written.
    bus.emit('core.stopping', { reason: 'abandoned' });
    secrets.close();
    db.close();
    lock.release();
  });
  return core;
}
