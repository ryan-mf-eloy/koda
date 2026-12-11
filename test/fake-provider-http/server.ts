import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { defaultRoutes } from './routes';

/**
 * The fake provider HTTP server (L28 §5.3 "Fake provider HTTP"): a loopback server answering the
 * model-list shapes of each brand, OpenAI-compatible `/models`, Ollama, LM Studio, OpenRouter's
 * `/api/v1/key` and a models.dev `api.json`, with scripted failures. It records every request
 * (method, path, headers, body) for assertions and the canary scan.
 *
 * Skeleton of the M2 freeze; package D owns it afterwards (per-brand shapes, `/api/show`, the
 * `/api/pull` stream, redirects).
 */

export interface RecordedRequest {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** A scripted answer. `hang` never answers (the client's timeout is under test). */
export type FakeReply =
  | { status: number; json?: unknown; text?: string; headers?: Record<string, string> }
  | { hang: true };

export type FakeRoute = (request: RecordedRequest) => FakeReply | undefined;

export interface FakeProviderServer {
  /** `http://127.0.0.1:<port>`; what test builds read as `KODA_TEST_PROVIDER_BASE`. */
  url: string;
  requests: RecordedRequest[];
  /** Answers the next requests to `path` with `replies`, in order, before the default routes. */
  script(method: string, path: string, ...replies: FakeReply[]): void;
  close(): Promise<void>;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, reply: FakeReply): void {
  if ('hang' in reply) return;
  const body = reply.json !== undefined ? JSON.stringify(reply.json) : (reply.text ?? '');
  const type = reply.json !== undefined ? 'application/json' : 'text/plain';
  res.writeHead(reply.status, { 'content-type': type, ...reply.headers });
  res.end(body);
}

export async function startFakeProviderServer(
  routes: readonly FakeRoute[] = defaultRoutes,
): Promise<FakeProviderServer> {
  const requests: RecordedRequest[] = [];
  const scripted = new Map<string, FakeReply[]>();
  const hanging = new Set<ServerResponse>();

  const server = createServer((req, res) => {
    void readBody(req).then((body) => {
      const recorded: RecordedRequest = {
        method: req.method ?? 'GET',
        path: req.url ?? '/',
        headers: { ...req.headers },
        body,
      };
      requests.push(recorded);
      const key = `${recorded.method} ${recorded.path.split('?')[0] ?? ''}`;
      const reply =
        scripted.get(key)?.shift() ??
        routes.reduce<FakeReply | undefined>(
          (found, route) => found ?? route(recorded),
          undefined,
        ) ??
        ({ status: 404, json: { error: 'not found' } } as const);
      if ('hang' in reply) hanging.add(res);
      send(res, reply);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    script(method, path, ...replies) {
      const key = `${method} ${path}`;
      scripted.set(key, [...(scripted.get(key) ?? []), ...replies]);
    },
    close() {
      for (const res of hanging) res.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
