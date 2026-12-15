import { spawn, type ChildProcess } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/websocket';
import WebSocket from 'ws';
import type { CreationForm } from '@koda/contracts/entities/agent';
import type { KodaClient } from '@koda/contracts/rpc';
import type { FakeProviderServer, FakeReply } from '../fake-provider-http';
import { validatingClient } from './validating-client';

/**
 * A real `koda-core` test build over dev attach, for the headless scenarios of L28 §5.5 (S1, S2,
 * S2a, S3, S14): `startCore` spawns `out/main/core-cli.js serve` on a data dir with
 * `KODA_TEST_PROVIDER_BASE` pointed at the fake provider server.
 */

export const ROOT = resolve(import.meta.dirname, '../..');
export const CORE_CLI = resolve(ROOT, 'out/main/core-cli.js');
const DEV_ORIGIN = 'http://localhost:5173';

export async function freePort(): Promise<number> {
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

export async function waitForFile(path: string, ms: number): Promise<string> {
  const deadline = Date.now() + ms;
  for (;;) {
    const text = await readFile(path, 'utf8').then(
      (content) => content.trim(),
      () => '',
    );
    if (text !== '') return text;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${path}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

export interface RealCore {
  client: KodaClient;
  child: ChildProcess;
  exited: Promise<number | null>;
  /** Closes the first client's socket (a window reload drops its connection). */
  drop(): void;
  /** A new client on its own socket (dev attach serves one connection at a time). */
  connect(): Promise<{ client: KodaClient; close(): void }>;
  stop(): Promise<void>;
}

/** `koda-core serve` on `dataDir` with dev attach; `faults` is `KODA_FAULTS`. */
export async function startCore(
  dirs: { dataDir: string; home: string },
  provider: FakeProviderServer,
  faults?: string,
): Promise<RealCore> {
  await rm(join(dirs.dataDir, 'dev-attach.token'), { force: true });
  const port = await freePort();
  const child = spawn(
    process.execPath,
    [
      CORE_CLI,
      'serve',
      '--data-dir',
      dirs.dataDir,
      '--listen',
      `127.0.0.1:${port}`,
      '--dev-attach',
    ],
    {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        PATH: process.env['PATH'] ?? '',
        HOME: dirs.home,
        USERPROFILE: dirs.home,
        KODA_TEST_PROVIDER_BASE: provider.url,
        KODA_TEST_HOOKS: '1',
        ...(faults ? { KODA_FAULTS: faults } : {}),
      },
    },
  );
  const exited = new Promise<number | null>((done) => child.once('exit', (code) => done(code)));
  const token = await waitForFile(join(dirs.dataDir, 'dev-attach.token'), 20_000);
  /** Dev attach serves one connection: a new one is refused until the Core saw the last close. */
  let closedOnce = false;
  const connect = async () => {
    for (let attempt = 0; ; attempt += 1) {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/rpc`, {
        headers: { Origin: DEV_ORIGIN },
      });
      await new Promise<void>((done, fail) => {
        socket.once('open', () => done());
        socket.once('error', fail);
      });
      // The token is bound to one socket; after a close the Core writes a fresh one.
      socket.send(
        attempt === 0 && !closedOnce
          ? token
          : await waitForFile(join(dirs.dataDir, 'dev-attach.token'), 5_000),
      );
      const link = new RPCLink({ websocket: socket as unknown as globalThis.WebSocket });
      const { client } = validatingClient(createORPCClient(link) as KodaClient);
      const close = () => {
        closedOnce = true;
        socket.close();
      };
      const accepted = await client.system.ping({}).then(
        () => true,
        () => false,
      );
      if (accepted) return { client, close };
      close();
      if (attempt >= 50) throw new Error('dev attach kept refusing the connection');
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const first = await connect();
  return {
    client: first.client,
    child,
    exited,
    connect,
    drop: () => first.close(),
    async stop() {
      first.close();
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await exited;
    },
  };
}

export const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
export const SSE = { 'content-type': 'text/event-stream' };
/** A streamed text reply in `parts` deltas, with usage (OpenAI-compatible chat completions). */
export function textReply(
  parts: readonly string[],
  pause?: { chunks: number; until: Promise<unknown> },
): FakeReply {
  const base = { id: 'c', object: 'chat.completion.chunk', created: 0, model: 'fake' };
  return {
    status: 200,
    headers: SSE,
    chunks: [
      ...parts.map((content, i) =>
        line({
          ...base,
          choices: [{ index: 0, delta: i === 0 ? { role: 'assistant', content } : { content } }],
        }),
      ),
      line({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }),
      line({
        ...base,
        choices: [],
        usage: { prompt_tokens: 50, completion_tokens: 10, total_tokens: 60 },
      }),
      'data: [DONE]\n\n',
    ],
    ...(pause ? { pause } : {}),
  };
}

export const toolCall = (name: string, args: Record<string, unknown>): FakeReply => ({
  status: 200,
  headers: SSE,
  chunks: [
    line({
      id: 'c',
      object: 'chat.completion.chunk',
      created: 0,
      model: 'fake',
      choices: [
        {
          index: 0,
          delta: {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call_1',
                type: 'function',
                function: { name, arguments: JSON.stringify(args) },
              },
            ],
          },
          finish_reason: null,
        },
      ],
    }),
    line({
      id: 'c',
      object: 'chat.completion.chunk',
      created: 0,
      model: 'fake',
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    }),
    'data: [DONE]\n\n',
  ],
});

export function agentForm(
  model: { providerId: string; modelId: string },
  mode: 'ask' | 'auto-edit',
): CreationForm {
  return {
    templateId: null,
    name: 'Crash bot',
    role: 'Helper',
    description: '',
    mascot: { seed: 'crash', shape: 'cloud', hue: 'moss', accessory: 'none' },
    providerId: model.providerId,
    modelId: model.modelId,
    effort: 'medium',
    instructions: 'Do exactly what the user asks, using the tools you have, then say done.',
    tools: [],
    skills: [],
    disabledSkills: [],
    knowledge: [],
    permissions: {
      mode,
      canSendMessages: false,
      canSpendMoney: false,
      canDeleteFiles: false,
      canPublish: false,
      audience: 'only-me',
    },
  };
}
