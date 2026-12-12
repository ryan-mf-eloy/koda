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
import { modelRefsOverDb, type Agents } from '../agents';
import type { ModelPolicyModule } from '../model-policy';
import type { ProviderNet } from '../provider-net';
import type { Providers } from '../providers';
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
import { buildContext } from './compose/context';
import { buildGuardrails } from './compose/guardrails';
import { buildModelPolicy, modelPolicyFacade } from './compose/model-policy';
import { buildApi } from './compose/api';
import { buildCoreObject } from './compose/core-object';
import { buildConversations, buildSearch } from './compose/engine';
import { buildEngineRuns } from './compose/engine-runs';
import { buildIdentity, buildKernel } from './compose/kernel';
import { buildProviderNet } from './compose/provider-net';
import { buildProcesses } from './compose/processes';
import { buildProviders } from './compose/providers';
import { buildRowMac } from './compose/row-mac';
import { buildSecrets } from './compose/secrets';
import { buildSettings } from './compose/settings';
import { buildToolInputs } from './compose/tools-ui';
import { bootStorage, buildStorage } from './compose/storage';
import { buildUsage } from './compose/usage';
import { createTools } from './compose/tools';
import type { Core, CoreOverrides, CorePorts, Opened } from './compose/types';

export {
  BOOT_STABLE_AFTER_MS,
  type BootFacts,
  type BootProgress,
  type ClientInfo,
  type Core,
  type CoreOverrides,
  type CorePorts,
  type CoreNetwork,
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
  // M2 (breakdown §2.5): providers is read late by the catalogue, the ledger, provider-net and
  // storage's import sanitizer; provider-net by the catalogue; model-policy by providers' hooks.
  const providersLate = late<Providers>('providers');
  const netLate = late<ProviderNet>('provider-net');
  const policyLate = late<ModelPolicyModule>('model-policy');
  const secrets = buildSecrets(k, redactor);
  // M3 step 2 (M): COVERED_ROWS, the one-time seal and the load at unlock (breakdown §2.5).
  const integrity = buildRowMac(k, secrets);
  const storage = buildStorage(k, { secrets, search: searchLate, providers: providersLate });
  const settings = buildSettings(k, agentsLate, engineLate);

  // --- M2, steps 2 to 6 of the breakdown §2.5. Step 1 (`k.domainBus`) is in `buildKernel`, step 7
  // (the facades and the `providers.setDefault` loader) in `buildApi` below, step 8 (providers'
  // import sanitizer, L02 AC 41) in `buildStorage`. Every port between them is the real one. ---
  // 2. catalogue: bundled snapshot, `CatalogueFetch` from provider-net, rows from providers.
  const catalogue = buildCatalogue(k, { settings, net: netLate, providers: providersLate });
  // 3. usage: catalogue price rules by model id through providers' directory; `isLocal`.
  const usage = buildUsage(k, { catalogue, providers: providersLate });
  // 4. provider-net: vault, redactor, ledger, effort, model targets and user hosts (providers).
  const providerNet = buildProviderNet(k, {
    secrets,
    redactor,
    usage,
    catalogue,
    providers: providersLate,
  });
  netLate.set(providerNet);
  // 5. providers: the one `AgentModelRefs` of the agents table, model-policy's hooks (late).
  const agentRefs = modelRefsOverDb({ db: k.db, feed: k.feed, clock: k.clock });
  const providers = buildProviders(k, {
    secrets,
    storage,
    catalogue,
    net: providerNet,
    agentRefs,
    policy: policyLate,
  });
  providersLate.set(providers);
  // 6. model-policy over providers' directory; agents and the engine consume its checks.
  const modelPolicy = buildModelPolicy(k, { directory: providers.directory, agentRefs });
  policyLate.set(modelPolicy);
  // --- end M2 ---
  // --- M3 (breakdown §2.5; each package adds its `compose/<area>.ts` and one call here, in order):
  // 2. secrets with row MAC (M): `prepareCovered`, `rowMac`, COVERED_ROWS, legacy seal (R104),
  //    load-time verification — runs right after `buildSecrets`, before anything reads covered rows.
  // 4. processes and sandbox (P)  5. workspace and tools (T, U), `GuardedFetch` (R109)
  // 6. guardrails (G, A), decision cache after step 2  7. context (X, `core/context`, R105)
  // 8. engine runs (S): log, projector, run store, scheduler, streams; message search source
  // 9. runtimes and runner (N, `core/engine/runner`): resolves `agents.runs`, active runs, activity
  // 10. inbox producers and needs-you (A), status and live (L)  11. recovery (V), before RPC serves.
  // Until then the M3 routes answer `rpc.not_found` (`routes/*`, m3-stubs.test). ---
  // 7. context (X): token accounting and `chat.slashCommands` (the engine read late).
  const context = buildContext(k, { engine: engineLate });
  // 6. guardrails, package G (L09 policy): rules, taint, egress lists, audit; A adds its block here.
  const guardrails = buildGuardrails(k, { secrets });
  // 4. processes and sandbox (P): spawner, registry, sandbox confiner, egress proxy, unsandboxed
  //    targets; `guardrails.setAllowUnsandboxed` is served once G's state reader exists.
  const procs = buildProcesses(k, { vault: secrets.vault });
  // 5 (U): agent inputs behind `toolInputs.answer`; S sets `toolInputs.sessionLog` (step 8).
  const toolInputs = buildToolInputs(k);
  // 5. tools (T): registry, result store, background jobs and the RPC facade (`compose/tools.ts`).
  const tools = createTools(k, { secrets, storage });

  const agents = buildAgents(k, {
    secrets,
    settings,
    engine: engineLate,
    catalog: modelPolicy.catalog,
  });
  agentsLate.set(agents);
  const engine = buildConversations(k, { agents, storage, modelCheck: modelPolicy.modelCheck });
  engineLate.set(engine);
  // M3 step 8 (S): sessions, runs, log, scheduler, session streams.
  const engineRuns = buildEngineRuns(k, {
    agents,
    engine,
    settings,
    modelCheck: modelPolicy.modelCheck,
  });
  const { search, inbox } = buildSearch(k, { agents, engine });
  searchLate.set(search);
  bootStorage(k, storage);
  // Background work once every port is wired (L01 §5.3): no catalogue refresh timer and no
  // provider boot work (seed, discovery, polls, stale sync) in safe mode; the RPC surface still
  // answers from the database.
  if (!k.config.safeMode) catalogue.start();
  providers.start({ safeMode: k.config.safeMode });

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
      catalogue: f?.catalogue ?? catalogue.api,
      providers: f?.providers ?? providers.facade,
      modelPolicy: f?.modelPolicy ?? modelPolicyFacade(modelPolicy),
      context: f?.context ?? context.facade,
      guardrails: f?.guardrails ?? guardrails.facade,
      ...(f?.sandbox ? { sandbox: f.sandbox } : {}),
      // M3 package A (`routes/approvals.ts`): composed at step 6 once `core/guardrails` exports it.
      safety: f?.safety,
      toolInputs: f?.toolInputs ?? toolInputs.facade,
      tools: f?.tools ?? tools.facade,
      sessions: f?.sessions ?? engineRuns.facade,
      integrity: f?.integrity ?? integrity,
    },
    settings,
    guards: {
      accessLoader: accessLoaders({
        'agents.update': (path, input) => agents.accessLoader.load(path, input),
        'conversations.update': (_path, input) => {
          const id = idOf(input);
          return Promise.resolve(id === undefined ? undefined : engine.service.updateAccessRow(id));
        },
        // M2 step 7: model-policy's `DefaultsAccessRow` (L04 §3, §5.9).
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
    // Stops the catalogue timer, drops provider-net's pooled sockets, then the data key from
    // memory and the Secure Form sweep (L03 §4.1).
    closeModules: () => {
      catalogue.stop();
      guardrails.policy.stop();
      providerNet.close();
      void procs.close();
      secrets.close();
    },
  });
  abandonHooks.set(core, abandon);
  vaults.set(core, secrets.vault);
  return core;
}
