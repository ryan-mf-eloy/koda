import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { KodaClient } from '@koda/contracts/rpc';
import { startFakeProviderServer, type FakeProviderServer } from '../fake-provider-http';
import { CORE_CLI, ROOT, startCore, type RealCore } from './real-core';
import { MOCK_MODEL, connectFakeModel, seedTeam, type ContractModel } from './seed';
import { validatingClient, type ObservedCall } from './validating-client';

/** One backend of the contract suite (L28 §5.4), behind the validating client. */
export interface ContractBackend {
  name: 'mock' | 'real';
  client: KodaClient;
  calls: ObservedCall[];
  /** The procedures this backend is held to: the mock's implemented list, or every path. */
  inScope(path: string): boolean;
  /**
   * The connection and model agent forms name: the mock's fixture, or on a real `team` backend a
   * fake Ollama model synced through public procedures (a `fresh` real Core holds none).
   */
  model?: ContractModel;
  /** The real Core's home directory: a temp folder, never the user's (`~/Koda` lives in it). */
  home?: string;
  /** The real Core's data dir (read-only checks of its database, e.g. the usage ledger). */
  dataDir?: string;
  /**
   * The fake provider server the real Core's test build reaches for every brand
   * (`KODA_TEST_PROVIDER_BASE`, L28 §5.3); the mock leg makes no network calls.
   */
  provider?: FakeProviderServer;
  close(): Promise<void>;
}

/**
 * `fresh`: the backend as it starts (the mock's default fixtures, or an empty real Core).
 * `empty`: a backend with nothing in it on both legs: the mock's `?seed=empty` (which equals a
 * fresh real Core, M2 breakdown §3 R-a) or an empty real Core. Suites that assert a fresh
 * install's state (the seeded provider rows, empty defaults) use it.
 * `team`: an empty backend seeded with the onboarding starter team through public procedures
 * (`seed.ts`), so both legs start from the same state (L28 §5.4).
 */
export type BackendState = 'fresh' | 'empty' | 'team';

export type TransportFactory = (state?: BackendState) => Promise<ContractBackend>;

/** What the suites need from `services/mock-core` (declared here: its source is renderer code). */
interface MockCoreModule {
  createMockCore(options: { params: URLSearchParams }): { client: KodaClient };
  MOCK_IMPLEMENTED: Record<string, string>;
  MOCK_SETTING_DEFAULTS: Record<string, { scope: string; default: unknown }>;
  MOCK_SETTINGS_ENV: Record<string, unknown>;
  MOCK_SETTINGS_REGISTRY_VERSION: number;
  KODA_MOCK_CORE_SENTINEL: string;
}

/**
 * Loads the mock Core module. The path is computed so `tsconfig.core.json`, which covers `test/`,
 * does not type-check renderer code (it uses the `@/` alias of the web config).
 */
export async function loadMockCore(): Promise<MockCoreModule> {
  const path = resolve(ROOT, 'src/renderer/src/services/mock-core/index.ts');
  return (await import(/* @vite-ignore */ path)) as MockCoreModule;
}

/** (a) The in-memory mock Core of the web build, frozen clock; empty when seeded by the suite. */
export const mockTransport: TransportFactory = async (state = 'fresh') => {
  const mock = await loadMockCore();
  const params = new URLSearchParams(state === 'fresh' ? 'live=off' : 'live=off&seed=empty');
  const core = mock.createMockCore({ params });
  const { client, calls } = validatingClient(core.client);
  if (state === 'team') await seedTeam(client);
  return {
    name: 'mock',
    client,
    calls,
    model: MOCK_MODEL,
    inScope: (path) => path in mock.MOCK_IMPLEMENTED,
    close: () => Promise.resolve(),
  };
};

// ---------------------------------------------------------------------------------------------
// (b) A real Core in a temp data dir, over the dev-attach WebSocket (L01 §5.13, L28 §5.1).

/**
 * The real leg runs with `KODA_CONTRACT_REAL=1` (`pnpm test:contract:real`, the `contract-real`
 * Vitest project), and then requires the headless Core test build (`out/main/core-cli.js`): a missing
 * build fails the suite rather than skipping the leg. The first message is the token as a text
 * frame.
 */
export const REAL_CORE_LEG = process.env['KODA_CONTRACT_REAL'] === '1';
if (REAL_CORE_LEG && !existsSync(CORE_CLI)) {
  throw new Error(
    `KODA_CONTRACT_REAL=1 needs ${CORE_CLI}: run \`pnpm test:contract:real\` (it builds with --mode test)`,
  );
}

/**
 * The spawned Core gets a temp data dir and a temp home (`HOME`, `USERPROFILE`), both under one
 * root removed on close: agent folders default to `<home>/Koda/agents` (L10 §5.5), and a contract
 * run must never write there under the real home. The Core is the test build
 * (`pnpm test:contract:real` builds with `--mode test`), so `KODA_TEST_PROVIDER_BASE` points every
 * brand, models.dev and local discovery at a fake provider server started for this backend.
 */
export const realTransport: TransportFactory = async (state = 'fresh') => {
  const root = await mkdtemp(join(tmpdir(), 'koda-contract-'));
  const dataDir = join(root, 'data');
  const home = join(root, 'home');
  let provider: FakeProviderServer | undefined;
  let core: RealCore | undefined;
  const cleanup = async () => {
    await core?.stop();
    await provider?.close();
    await rm(root, { recursive: true, force: true });
  };
  try {
    await mkdir(dataDir);
    await mkdir(home);
    await writeFile(join(dataDir, '.koda-dev'), '');
    provider = await startFakeProviderServer();
    core = await startCore({ dataDir, home }, provider);
    const { client, calls } = core;
    if (state === 'team') await seedTeam(client);
    const model = state === 'team' ? await connectFakeModel(client, provider.url) : undefined;
    let closing: Promise<void> | undefined;
    return {
      name: 'real',
      client,
      calls,
      ...(model === undefined ? {} : { model }),
      inScope: () => true,
      home,
      dataDir,
      provider,
      close: () => (closing ??= cleanup()),
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
};

/** The legs a suite runs: the mock always, the real Core when available. */
export const LEGS: { name: 'mock' | 'real'; factory: TransportFactory; enabled: boolean }[] = [
  { name: 'mock', factory: mockTransport, enabled: true },
  { name: 'real', factory: realTransport, enabled: REAL_CORE_LEG },
];
