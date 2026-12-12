import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, KodaError } from '../../kernel';
import { createTransport } from '../transport';
import { createGuardedFetch, type GuardedFetchOptions } from './guarded-fetch';

/**
 * The `web-fetch` loopback exception (L03 §5.11, AC 17; L08 AC 26): a coding agent may fetch its
 * own dev server on a port its session's shell job holds, on the local target, never a Koda port;
 * every other loopback target stays refused.
 */

let server: Server;
let port: number;
const requests: string[] = [];

beforeEach(async () => {
  requests.length = 0;
  server = createServer((req, res) => {
    requests.push(req.url ?? '/');
    res.setHeader('content-type', 'text/html');
    res.end('<h1>dev server</h1>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

function guard(options: { held?: Record<string, number[]>; koda?: number[] } = {}) {
  const transport = createTransport({ httpsProxy: 'http://127.0.0.1:9' });
  return createGuardedFetch({
    clock: new FakeClock(),
    resolver: () => Promise.reject(new Error('no DNS for loopback')),
    transport,
    sessionPorts: {
      forSession: (sessionId) => Promise.resolve(options.held?.[sessionId] ?? []),
    },
    kodaPorts: { list: () => options.koda ?? [] },
    mediaAllowlist: { allows: () => false },
  });
}

async function code(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof KodaError) return error.code;
    throw error;
  }
  return 'ok';
}

const own: GuardedFetchOptions = { sessionId: 'ses_A', local: true };

describe('L03 AC 17 / L08 AC 26: web_fetch reaches a loopback port its own session holds', () => {
  it('succeeds for the port held by a shell job of the same session, without the proxy', async () => {
    const g = guard({ held: { ses_A: [port] } });
    for (const host of ['127.0.0.1', 'localhost']) {
      const response = await g.fetch('web-fetch', `http://${host}:${port}/app`, own);
      expect(response.status).toBe(200);
      expect(response.loopback).toBe(true);
    }
    expect(requests).toEqual(['/app', '/app']);
  });

  it('fails net.ssrf_blocked for a port held by another session', async () => {
    const g = guard({ held: { ses_B: [port] } });
    expect(await code(g.fetch('web-fetch', `http://127.0.0.1:${port}/`, own))).toBe(
      'net.ssrf_blocked',
    );
  });

  it("fails net.ssrf_blocked for a port Koda's own server listens on", async () => {
    const g = guard({ held: { ses_A: [port] }, koda: [port] });
    expect(await code(g.fetch('web-fetch', `http://127.0.0.1:${port}/`, own))).toBe(
      'net.ssrf_blocked',
    );
  });

  it('fails net.ssrf_blocked for a port no Koda-started process holds', async () => {
    const g = guard({ held: { ses_A: [port + 1] } });
    expect(await code(g.fetch('web-fetch', `http://127.0.0.1:${port}/`, own))).toBe(
      'net.ssrf_blocked',
    );
  });

  it('applies only to web-fetch, on the local target, with a session', async () => {
    const g = guard({ held: { ses_A: [port] } });
    const url = `http://127.0.0.1:${port}/`;
    expect(await code(g.fetch('link-preview', url, own))).toBe('net.ssrf_blocked');
    expect(await code(g.fetch('web-fetch', url, { ...own, local: false }))).toBe(
      'net.ssrf_blocked',
    );
    expect(await code(g.fetch('web-fetch', url))).toBe('net.ssrf_blocked');
    expect(requests).toEqual([]);
  });

  it('re-checks a redirect from the dev server to another loopback port', async () => {
    server.removeAllListeners('request');
    server.on('request', (_req, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${port + 1}/` });
      res.end();
    });
    const g = guard({ held: { ses_A: [port] } });
    expect(await code(g.fetch('web-fetch', `http://127.0.0.1:${port}/`, own))).toBe(
      'net.ssrf_blocked',
    );
  });
});
