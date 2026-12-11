import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/websocket';
import WebSocket from 'ws';
import type { KodaClient } from '@koda/contracts/rpc';
import { validatingClient, type ObservedCall } from './validating-client';

const ROOT = resolve(import.meta.dirname, '../..');

/** One backend of the contract suite (L28 §5.4), behind the validating client. */
export interface ContractBackend {
  name: 'mock' | 'real';
  client: KodaClient;
  calls: ObservedCall[];
  /** The procedures this backend is held to: the mock's implemented list, or every path. */
  inScope(path: string): boolean;
  close(): Promise<void>;
}

export type TransportFactory = () => Promise<ContractBackend>;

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

/** (a) The in-memory mock Core of the web build, frozen clock, default seed. */
export const mockTransport: TransportFactory = async () => {
  const mock = await loadMockCore();
  const core = mock.createMockCore({ params: new URLSearchParams('live=off') });
  const { client, calls } = validatingClient(core.client);
  return {
    name: 'mock',
    client,
    calls,
    inScope: (path) => path in mock.MOCK_IMPLEMENTED,
    close: () => Promise.resolve(),
  };
};

// ---------------------------------------------------------------------------------------------
// (b) A real Core in a temp data dir, over the dev-attach WebSocket (L01 §5.13, L28 §5.1).

const CORE_CLI = resolve(ROOT, 'out/main/core-cli.js');
const DEV_ORIGIN = 'http://localhost:5173';

/**
 * The real leg runs when the headless Core is built (`out/main/core-cli.js`) and
 * `KODA_CONTRACT_REAL=1`. It stays off until package P1 (dev-attach listener) merges: the first
 * message envelope `{ type: 'auth', token }` below is this harness's assumption until then.
 */
export const REAL_CORE_LEG = process.env['KODA_CONTRACT_REAL'] === '1' && existsSync(CORE_CLI);

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => done(port));
    });
  });
}

async function waitForFile(path: string, ms: number): Promise<string> {
  const deadline = Date.now() + ms;
  for (;;) {
    try {
      return (await readFile(path, 'utf8')).trim();
    } catch {
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${path}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

async function openSocket(url: string, token: string): Promise<WebSocket> {
  const socket = new WebSocket(url, { headers: { Origin: DEV_ORIGIN } });
  await new Promise<void>((done, fail) => {
    socket.once('open', () => done());
    socket.once('error', fail);
  });
  socket.send(JSON.stringify({ type: 'auth', token }));
  return socket;
}

export const realTransport: TransportFactory = async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'koda-contract-'));
  await writeFile(join(dataDir, '.koda-dev'), '');
  const port = await freePort();
  const child: ChildProcess = spawn(
    process.execPath,
    [CORE_CLI, 'serve', '--data-dir', dataDir, '--listen', `127.0.0.1:${port}`, '--dev-attach'],
    { stdio: ['ignore', 'ignore', 'inherit'], env: { PATH: process.env['PATH'] ?? '' } },
  );
  const token = await waitForFile(join(dataDir, 'dev-attach.token'), 20_000);
  const socket = await openSocket(`ws://127.0.0.1:${port}/rpc`, token);
  const link = new RPCLink({ websocket: socket as unknown as globalThis.WebSocket });
  const { client, calls } = validatingClient(createORPCClient(link) as KodaClient);
  return {
    name: 'real',
    client,
    calls,
    inScope: () => true,
    close: async () => {
      socket.close();
      child.kill('SIGTERM');
      await new Promise((r) => child.once('exit', r));
      await rm(dataDir, { recursive: true, force: true });
    },
  };
};

/** The legs a suite runs: the mock always, the real Core when available. */
export const LEGS: { name: 'mock' | 'real'; factory: TransportFactory; enabled: boolean }[] = [
  { name: 'mock', factory: mockTransport, enabled: true },
  { name: 'real', factory: realTransport, enabled: REAL_CORE_LEG },
];
