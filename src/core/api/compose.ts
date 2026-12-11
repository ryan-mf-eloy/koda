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
import type { DataDirLock, Db } from '../db';
import { applyPendingReplacement, applyRestoreRequest, storageLayout } from '../storage';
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
import { bootProgressOf } from './compose/migrate-progress';
import { buildAgents } from './compose/agents';
import { buildCatalogue } from './compose/catalogue';
import { buildModelPolicy, modelPolicyFacade } from './compose/model-policy';
import { buildApi } from './compose/api';
import { buildCoreObject } from './compose/core-object';
import { buildConversations, buildSearch } from './compose/engine';
import { buildIdentity, buildKernel } from './compose/kernel';
import { buildProviders } from './compose/providers';
import { buildSecrets } from './compose/secrets';
import { buildSettings } from './compose/settings';
import { bootStorage, buildStorage } from './compose/storage';
import { buildUsage } from './compose/usage';
import type { Core, CoreOverrides, CorePorts, Opened } from './compose/types';

export {
  BOOT_STABLE_AFTER_MS,
  type BootFacts,
  type BootProgress,
  type ClientInfo,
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
    const migrations = ports.migrations ?? MIGRATIONS;
    const storage = storageLayout(layout.root);
    // L01 §4.1, §6: "Restore backup" from main's failed-start dialog, staged as a replacement.
    const known = new Set(migrations.map((m) => m.id));
    applyRestoreRequest(storage, {
      clock,
      ids: ports.ids,
      logger,
      isKnownHead: (h) => known.has(h),
    });
    // L02 §4.4, §5.11: finish a committed replacement or wipe before the database opens.
    const wiped = applyPendingReplacement(storage);
    db = openDb(layout.db, { clock, logger });
    // Step 5 (L01 §5.2), with `boot.progress` for the backup and each migration as it starts.
    const onStep = bootProgressOf(ports.bootProgress);
    const migrated = runMigrations(db, {
      migrations,
      appVersion,
      clock,
      logger,
      backupDir: layout.preMigrateBackups,
      dbFile: layout.db,
      ...(ports.freeDiskBytes ? { freeDiskBytes: ports.freeDiskBytes } : {}),
      ...(onStep ? { onStep } : {}),
    });
    const opened = { appVersion, layout, lock, db, schemaHead: migrated.head, startedAt, wiped };
    return compose(config, ports, overrides, opened);
  } catch (error) {
    db?.close();
    lock?.release();
    throw asKodaError(error);
  }
}

/** Wires the modules in the M1 and M2 breakdown §2.5 order, then the API and the `Core` object. */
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
  // --- M2 step 6 (package C): model-policy, built before agents and the engine, which consume
  // its `catalog` (`ModelCatalog`) and `modelCheck` (`ModelCheck`). Its access loader and facade
  // are passed to the API below. `directory` is providers' `ProviderDirectory` once step 5
  // (package B) lands; null until then (agents and the engine keep their M1 behaviour). ---
  const modelPolicy = buildModelPolicy(k, { directory: null });
  // --- end M2 step 6 ---
  const agents = buildAgents(k, {
    secrets,
    settings,
    engine: engineLate,
    catalog: modelPolicy.catalog,
  });
  agentsLate.set(agents);
  const engine = buildConversations(k, { agents, storage, modelCheck: modelPolicy.modelCheck });
  engineLate.set(engine);
  const { search, inbox } = buildSearch(k, { agents, engine });
  searchLate.set(search);
  bootStorage(k, storage);

  // --- M2 (breakdown §2.5), one block per module in this order; each lands with its package. ---
  // 1. kernel: `k.domainBus` (bus-only events of the catalogue), built in `buildKernel`.
  // 2. catalogue (package A, `compose/catalogue.ts`): bundled snapshot from `resources/`,
  //    `CatalogueFetch` from provider-net (late), settings reader. The background refresh is a
  //    clock timer (boot + 60 s, L04 §5.3), never started in safe mode (L01 §5.3).
  // --- catalogue (package A) ---
  const catalogue = buildCatalogue(k, { settings });
  if (!k.config.safeMode) catalogue.start();
  // --- end catalogue ---
  // 3. usage (package F, `compose/usage.ts`): `PriceRules` from catalogue, `timezone`, clock.
  // --- usage (package F) ---
  // The ledger's `record` is provider-net's `UsageRecorder` at step 4 (drop the `_` when wired).
  const _usage = buildUsage(k);
  // --- end usage ---
  // 4. provider-net (package D, `compose/provider-net.ts`): `SecretStore` from secrets,
  //    `UsageRecorder` from usage, the egress allow-list (compiled hosts + user base URLs, late).
  // 5. providers (package B, `compose/providers.ts`): catalogue, provider-net, secrets, `Jobs`,
  //    `AgentModelRefs` from agents, `DefaultsHooks` from model-policy (late). Boot work (not in
  //    safe mode): seed brand rows, first discovery probe, OpenRouter poll, stale-sync.
  // >>> M2 step 5: providers (package B)
  const providers = buildProviders(k, { secrets, storage });
  // <<< M2 step 5
  // 6. model-policy (package C, `compose/model-policy.ts`): built above, before agents (its
  //    `ModelCatalog`, with the crossing rule) and the engine (its `ModelCheck`); providers' step 5
  //    gives it the directory and calls its `hooks` (`DefaultsHooks`).
  // 7. api: the three facades below and the `providers.setDefault` access loader.
  // 8. storage: providers' `ImportSanitizer` contribution (L02 AC 41).
  // --- end M2 ---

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
      // M2 step 7: replaced by the modules' facades as packages A, B and C land.
      catalogue: f?.catalogue ?? catalogue.api,
      providers: f?.providers ?? providers.facade,
      modelPolicy: f?.modelPolicy ?? modelPolicyFacade(modelPolicy),
    },
    settings,
    guards: {
      accessLoader: accessLoaders({
        'agents.update': (path, input) => agents.accessLoader.load(path, input),
        'conversations.update': (_path, input) => {
          const id = idOf(input);
          return Promise.resolve(id === undefined ? undefined : engine.service.updateAccessRow(id));
        },
        // M2 step 7 (package C): model-policy's `DefaultsAccessRow` (L04 §3, §5.9).
        'providers.setDefault': (_path, input) =>
          Promise.resolve(modelPolicy.accessLoader.load(input)),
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
    closeModules: () => {
      catalogue.stop();
      secrets.close();
    },
  });
  abandonHooks.set(core, abandon);
  vaults.set(core, secrets.vault);
  return core;
}
