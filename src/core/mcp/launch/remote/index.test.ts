import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { McpServerDraft } from '@koda/contracts/entities/mcp';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { hostInstallers, NPM_INTEGRITY } from '../../../../../test/fixtures/m10-host-mcp';
import { harness } from '../../../../../test/fixtures/mcp-launch/harness';
import { fakeMachine } from '../../../../../test/fixtures/mcp-launch/host';
import { desktop } from '../../../../../test/fixtures/mcp-launch/testing';
import { KodaError } from '../../../kernel';
import { sha256Hex } from '../../../workspace';
import { createHostLaunch, createMcpLauncher } from '../index';

/** npm servers of an SSH host, with a folder of this computer as the host (L15 §5.15). */

async function setup() {
  const h = await harness();
  const home = join(h.home, 'host');
  mkdirSync(home);
  hostInstallers(home);
  const machine = fakeMachine(home);
  const reach = vi.fn(async (_hostId: string) => machine);
  h.transport.send.mockImplementation(async () =>
    Response.json({ version: '1.2.0', dist: { integrity: NPM_INTEGRITY } }),
  );
  const kept = new Map<string, Buffer>();
  h.locks.put.mockImplementation(async (bytes: Buffer) => {
    const id = sha256Hex(bytes);
    h.db.conn
      .prepare(
        "INSERT OR IGNORE INTO blobs(id,size_bytes,mime,created_at) VALUES(?,?,'application/json',0)",
      )
      .run(id, bytes.length);
    kept.set(id, bytes);
    return id;
  });
  h.locks.get.mockImplementation(async (id: string) => kept.get(id));
  const { redactor, transport, ids } = h;
  const start = () =>
    createMcpLauncher({
      ...h,
      host: createHostLaunch({ ids, redactor, transport, machine: reach }),
    });
  const m = start();
  onTestFinished(async () => {
    await m.close();
    await h.cleanup();
  });
  const draft: McpServerDraft = {
    ...{ name: 'npm', transport: 'stdio', scope: { kind: 'workspace' } },
    ...{ hostId: h.ids.next('hst'), launch: { kind: 'npm', name: 'example' }, args: ['plain'] },
  };
  const installs = () => readFileSync(join(home, 'install-log'), 'utf8').trim().split('\n');
  const folders = () => readdirSync(join(machine.root, 'pkgs/npm/example@1.2.0'));
  return { h, m, home, machine, reach, draft, installs, folders, kept, start };
}

describe.skipIf(process.platform === 'win32')('an npm server on a host', () => {
  it('L15 AC 33: installs there from the reviewed lock, and a changed lock blocks the start', async () => {
    const { h, m, home, draft, installs, folders, kept, start } = await setup();
    const { value } = await m.createServer(draft, desktop);
    const { id, configHash } = value;
    await m.consent({ id, configHash }, desktop);
    expect(value.consentSummary).toMatchObject({ integrity: NPM_INTEGRITY, lockedDependencies: 0 });
    expect(installs()).toHaveLength(1);
    expect(installs()[0]).toMatch(/^npm install .*--ignore-scripts.* HOME=.*\/pkgs\/npm\//);
    const lease = await m.acquire(id, 'preview');
    lease.release();
    await m.stop({ id }, desktop);
    // The files of the review serve this start.
    expect(installs()).toHaveLength(1);
    const [folder = ''] = folders();

    // Somebody changed them: they are installed again from the lock.
    const file = join(home, '.koda/n/one/mcp/pkgs/npm/example@1.2.0', folder);
    appendFileSync(join(file, 'node_modules/example/index.mjs'), '// changed');
    (await m.acquire(id, 'preview')).release();
    await m.stop({ id }, desktop);
    expect(installs()).toHaveLength(2);
    expect(installs()[1]).toContain('npm ci ');
    expect(folders()).not.toContain(folder);
    expect(folders()).toHaveLength(1);

    // A Core that begins removes what its predecessor left, before it installs.
    const later = start();
    onTestFinished(() => later.close());
    (await later.acquire(id, 'preview')).release();
    await later.stop({ id }, desktop);
    expect(installs()).toHaveLength(3);
    expect(folders()).toHaveLength(1);

    for (const key of kept.keys()) kept.set(key, Buffer.from('{}'));
    const peers = h.peers.length;
    await expect(later.acquire(id, 'preview')).rejects.toMatchObject({
      code: 'mcp.install_failed',
    });
    expect(h.peers).toHaveLength(peers);
  });

  it('L15 §5.15: a host without a new enough Node.js says so, and nothing stays there', async () => {
    const { m, home, machine, draft } = await setup();
    rmSync(join(home, 'lib'), { recursive: true });
    await expect(m.createServer(draft, desktop)).rejects.toMatchObject({
      code: 'mcp.runtime_missing',
      messageRef: { params: { tool: 'node' } },
    });
    expect(existsSync(machine.root)).toBe(false);
  });

  it('L15 §5.15: a host that is away is no failure of the server, and is asked again', async () => {
    const { m, h, reach, draft } = await setup();
    const { value } = await m.createServer(draft, desktop);
    const { id, configHash } = value;
    await m.consent({ id, configHash }, desktop);
    h.enabled(id);
    for (let i = 0; i < 6; i++) {
      reach.mockRejectedValueOnce(new KodaError('host.offline'));
      await expect(m.acquire(id, 'use')).rejects.toMatchObject({ code: 'host.offline' });
    }
    (await m.acquire(id, 'use')).release();
  });
});
