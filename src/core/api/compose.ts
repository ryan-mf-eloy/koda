import { randomBytes } from 'node:crypto';
import type { Activity, BootPhaseSchema } from '@koda/contracts/host-bridge';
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
  openDb,
  runMigrations,
  type ChangeFeed,
  type DataDirLock,
  type Db,
  type Migration,
  type SettingsRepository,
} from '../db';
import { createBoot } from './boot';
import { recordBoot } from './boot-record';
import { createIdempotencyStore } from './idempotency';
import { createLifecycle, type Lifecycle } from './lifecycle';
import { passThroughGuards } from './port-defaults';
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
    const opened = { appVersion, layout, lock, db, schemaHead: migrated.head, startedAt };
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

  // Module blocks (M1 breakdown §2.5) replace these `undefined`s as each package lands.
  const facades: ModuleFacades = {
    secrets: overrides.facades?.secrets,
    storage: overrides.facades?.storage,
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
    db.close();
    lock.release();
  });
  return core;
}
