import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { expect, test } from '@playwright/test';
import { startFakeProviderServer } from '../../test/fake-provider-http';
import { launch } from './launch';

async function devServer() {
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<!doctype html><title>Local renderer</title>');
  });
  const socket = new WebSocketServer({ server });
  socket.on('connection', (client) => {
    client.send('vite');
    client.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('missing dev port');
  return {
    url: `http://127.0.0.1:${address.port}`,
    async close() {
      socket.close();
      server.close();
      await once(server, 'close');
    },
  };
}

test('L03 §5.8: the dev session can load the configured origin and rejects a second loopback server', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'koda-dev-origin-'));
  const dev = await devServer();
  const other = await startFakeProviderServer([() => ({ status: 200 })]);
  try {
    const app = await launch(dataDir, { ELECTRON_RENDERER_URL: dev.url });
    try {
      await app.firstWindow();
      await expect
        .poll(() => app.windows().some((page) => page.url() === dev.url + '/'))
        .toBe(true);
      const page = app.windows().find((p) => p.url() === dev.url + '/');
      if (!page) throw new Error('missing dev renderer');
      const greeting = await page.evaluate(
        () =>
          new Promise<string>((done) => {
            const socket = new WebSocket(location.origin.replace(/^http/, 'ws'));
            socket.onmessage = ({ data }) => done(String(data));
            socket.onerror = () => done('blocked');
          }),
      );
      expect(greeting).toBe('vite');
      const result = await app.evaluate(
        async ({ BrowserWindow }, [origin, blocked]) => {
          const ui = BrowserWindow.getAllWindows().find(
            (w) => w.webContents.getURL() === origin + '/',
          )?.webContents.session;
          if (!ui) throw new Error('missing dev session');
          const local = await ui.fetch(origin + '/entry');
          const policy = local.headers.get('content-security-policy');
          const next = await ui.fetch(blocked + '/image').then(
            (reply) => reply.status,
            (error: unknown) => (error instanceof Error ? error.message : 'unknown'),
          );
          return { local: local.status, policy, next };
        },
        [dev.url, other.url] as const,
      );
      expect(result.local).toBe(200);
      expect(result.policy).toContain("default-src 'self'");
      expect(result.next).toBe('net::ERR_BLOCKED_BY_CLIENT');
      expect(other.requests).toHaveLength(0);
    } finally {
      await app.close();
    }
  } finally {
    await Promise.all([dev.close(), other.close()]);
    rmSync(dataDir, { recursive: true, force: true });
  }
});
