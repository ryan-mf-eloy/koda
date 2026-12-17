import { Client } from '@modelcontextprotocol/client';
import { writeFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, vi, onTestFinished } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { desktopFixture } from './m4-fixture';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));

it('L15 AC 6 invalidates the disconnected SDK peer before child exit and retries only once', async () => {
  const t = await desktop();
  const { mcp } = t.client;
  const connect = vi.spyOn(Client.prototype, 'connect');
  onTestFinished(() => connect.mockRestore());
  const script = join(t.home, 'disconnect.mjs');
  const fixture = pathToFileURL(await realpath('test/fixtures/mcp-launch/platform-server.mjs'));
  await writeFile(
    script,
    [
      "import { existsSync } from 'node:fs';",
      'await import(' + JSON.stringify(fixture.href) + ');',
      "const watch = setInterval(() => { if (existsSync(new URL('release', import.meta.url))) clearInterval(watch); }, 10);",
    ].join('\n'),
  );
  const {
    value: { id, configHash },
  } = await mcp.createServer({
    name: 'disconnect',
    transport: 'stdio',
    scope: { kind: 'workspace' },
    launch: { kind: 'binary', command: process.execPath },
    args: [script],
    cwd: t.home,
  });
  await mcp.consent({ id, configHash });
  const status = async () => (await mcp.getServer({ id })).status;
  const count = (live: boolean) =>
    t.db
      .prepare(
        "SELECT count(*) FROM processes WHERE owner='mcp'" + (live ? ' AND ended_at IS NULL' : ''),
      )
      .pluck()
      .get();
  try {
    const { value: preview } = await mcp.previewTools({ id });
    await mcp.setEnabled({ id, enabled: true, toolsHash: preview.toolsHash });
    expect(await status()).toBe('running');
    const pipe = connect.mock.calls.at(-1)?.[0];
    if (!pipe) throw new Error('Expected a supervised transport');
    await pipe.close();
    expect(count(true)).toBe(1);
    expect(await status()).toBe('error');
    t.clock.advance(1200);
    expect(await status()).toBe('error');
    expect(count(false)).toBe(1);
  } finally {
    await writeFile(join(t.home, 'release'), '');
  }
  await expect.poll(status, { timeout: 5000 }).toBe('running');
  expect(count(false)).toBe(2);
  await mcp.stop({ id });
  t.clock.advance(60000);
  expect(await status()).toBe('stopped');
  expect(count(false)).toBe(2);
});
