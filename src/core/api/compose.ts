import {
  CORE_VERSION,
  KodaError,
  asKodaError,
  dataDirLayout,
  ensureDataDir,
  toIso,
} from '../kernel';
import type { CoreConfig } from '../kernel';
import { MIGRATIONS, acquireDataDirLock, openDb, runMigrations } from '../db';
import type { DataDirLock, Db, Migration } from '../db';
import { applyPendingReplacement, storageLayout } from '../storage';
import type { Agents } from '../agents';
import type { ConversationsModule } from '../engine';
import type { SearchService } from '../search';
import {
  createRedactor,
  parseVaultArgs,
  redactingLogger,
  runVaultCommand,
  type Vault,
  type VaultCliIo,
} from '../secrets';
import { createLifecycle } from './lifecycle';
import { accessLoaders, idOf } from './compose/access';
import { late } from './compose/late';
import { buildAgents } from './compose/agents';
import { buildApi } from './compose/api';
import { buildCoreObject } from './compose/core-object';
import { buildConversations, buildSearch } from './compose/engine';
import { buildIdentity, buildKernel } from './compose/kernel';
import { buildSecrets } from './compose/secrets';
import { buildSettings } from './compose/settings';
import { bootStorage, buildStorage } from './compose/storage';
import type { Core, CoreOverrides, CorePorts, Opened } from './compose/types';

export {
  BOOT_STABLE_AFTER_MS,
  type BootFacts,
  type BootProgress,
  type Core,
  type CoreOverrides,
  type CorePorts,
  type CoreStopReason,
} from './compose/types';

const abandonHooks = new WeakMap<Core, () => void>();
const vaults = new WeakMap<Core, Vault>();

/**
 * `koda-core vault init|change-passphrase` (L01 §5.13, L03 §5.1) against an open Core's vault.
 * `argv` starts at `vault`; anything else fails `core.invalid_config` (exit 2).
 */
export async function runVaultCli(core: Core, argv: readonly string[], io: VaultCliIo) {
  const vault = vaults.get(core);
  if (!vault) throw new KodaError('core.internal', { detail: 'vault not composed' });
  await runVaultCommand(parseVaultArgs(argv), vault, io);
}

/**
 * Releases a Core's database and lock without the clean-shutdown mark, as process death does
 * (tests of crash recovery; not exported from `index.ts`).
 */
export function abandonCore(core: Core): void {
  abandonHooks.get(core)?.();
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
      devAttach: false,
    });
    // L02 §4.4, §5.11: finish a committed replacement or wipe before the database opens.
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

/** Wires the modules in the M1 breakdown §2.5 order, then the API and the `Core` object. */
function compose(
  config: CoreConfig,
  ports: CorePorts,
  overrides: CoreOverrides,
  opened: Opened,
): Core {
  // L03 §5.6: one redactor masks every line the Core logs, the interceptor's included.
  const redactor = ports.redactor ?? createRedactor();
  const logger = ports.redactor ? ports.logger : redactingLogger(ports.logger, redactor);
  const k = buildKernel(config, { ...ports, logger, redactor }, overrides, opened);
  // Step 8 of L01 §5.2: L06 recovery (M3); jobs recovery is storage's (`storage.boot`).
  overrides.recovery?.recover({
    previousShutdown: k.facts.previousShutdown,
    previousBootStable: k.facts.previousBootStable,
    bootId: k.facts.bootId,
  });
  // Filled once the router exists: only procedures with a real handler are advertised.
  let capabilities: readonly string[] = [];
  const identity = buildIdentity(k, () => capabilities);

  const agentsLate = late<Agents>('agents');
  const engineLate = late<ConversationsModule>('conversations');
  const searchLate = late<SearchService>('search');
  const secrets = buildSecrets(k, redactor);
  const storage = buildStorage(k, { secrets, search: searchLate });
  const settings = buildSettings(k, agentsLate, engineLate);
  const agents = buildAgents(k, { secrets, settings, engine: engineLate });
  agentsLate.set(agents);
  const engine = buildConversations(k, { agents, storage });
  engineLate.set(engine);
  const { search, inbox } = buildSearch(k, { agents, engine });
  searchLate.set(search);
  bootStorage(k, storage);

  const lifecycle = createLifecycle();
  const f = overrides.facades;
  const api = buildApi(k, {
    facades: {
      secrets: f?.secrets ?? secrets.api,
      storage: f?.storage ?? storage.service,
      agents: f?.agents ?? agents.service,
      settings: f?.settings ?? settings,
      conversations: f?.conversations ?? engine.service,
      search: f?.search ?? { search, inbox },
    },
    settings,
    guards: {
      accessLoader: accessLoaders({
        'agents.update': (path, input) => agents.accessLoader.load(path, input),
        'conversations.update': (_path, input) => {
          const id = idOf(input);
          return Promise.resolve(id === undefined ? undefined : engine.service.updateAccessRow(id));
        },
      }),
      disk: storage.diskGuard,
    },
    lifecycle,
    ...identity,
  });
  capabilities = api.capabilities;

  const { core, abandon } = buildCoreObject(k, {
    ...api,
    lifecycle,
    info: identity.info,
    hello: identity.hello,
    // Drops the data key from memory and stops the Secure Form sweep (L03 §4.1).
    closeModules: () => secrets.close(),
  });
  abandonHooks.set(core, abandon);
  vaults.set(core, secrets.vault);
  return core;
}
