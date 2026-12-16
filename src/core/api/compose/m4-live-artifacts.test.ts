import { mkdirSync, realpathSync, writeFileSync, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { tableForm } from '../../../../test/fixtures/agent-validation-table';
import { tempDir } from '../../kernel/testing';
import { openCoreWithRestore } from '../compose';
import {
  connectFakeOllama,
  createInProcessClient,
  fakeHostBridge,
  fakeOsUser,
  openTestCore,
  testKeyWrapper,
} from '../testing';

// Keep native delivery, but allow a real open handle to report a runtime error.
const handles = vi.hoisted(() => new Map<string, FSWatcher>());
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return {
    ...fs,
    watch(...args: Parameters<typeof fs.watch>) {
      const handle = fs.watch(...args);
      const path = String(args[0]);
      handles.set(path, handle);
      handle.once('close', () => {
        if (handles.get(path) === handle) handles.delete(path);
      });
      return handle;
    },
  };
});

async function live() {
  const server = await startFakeProviderServer([...defaultRoutes]);
  onTestFinished(() => server.close());
  const home = tempDir();
  onTestFinished(home.cleanup);
  const t = openTestCore({ flavour: 'desktop' }, undefined, {
    ports: {
      osUser: fakeOsUser({ homeDir: home.path }),
      keyWrapper: testKeyWrapper(),
      hostBridge: fakeHostBridge({ 'vault.anchorRead': () => ({ unsupported: true }) }),
      network: { testProviderBase: server.url },
    },
  });
  onTestFinished(() => t.close());
  const { config, ports } = t.core;
  await t.core.drain('quit', 15000);
  const boot = async () => {
    const core = await openCoreWithRestore(config, ports);
    core.markReady();
    return core;
  };
  let core = await boot();
  onTestFinished(async () => {
    await core.drain('quit', 15000);
  });
  const client = createInProcessClient(core);
  const { passphrase, clock } = t;
  await client.vault.setup({ method: 'passphrase', passphrase });
  const model = await connectFakeOllama(client, server.url);
  const form = tableForm(model.providerId, { modelId: model.modelId });
  const { value: agent } = await client.agents.create({ form });
  const root = realpathSync.native(agent.storage.outputDir);
  const next = join(home.path, 'Koda', 'mount', 'moved');
  async function change() {
    mkdirSync(next, { recursive: true });
    await client.agents.update({
      id: agent.id,
      rev: agent.rev,
      patch: { storage: { outputDir: next } },
    });
    return realpathSync.native(next);
  }
  async function restart() {
    await core.drain('quit', 15000);
    core = await boot();
    const other = createInProcessClient(core);
    await other.vault.unlock({ passphrase });
    return other;
  }
  const state = (path: string) =>
    core.db.conn.prepare('select state from artifacts where path=?').pluck().get(path);
  return { root, change, clock, state, client, agentId: agent.id, restart };
}

it('L14 AC 11: creation and signed output changes switch live discovery without opening the gallery', async () => {
  const t = await live();
  const observe = async (root: string) => {
    await expect.poll(() => handles.has(root)).toBe(true);
    const path = join(root, 'notice.md');
    writeFileSync(path, 'first');
    await expect
      .poll(
        () => {
          t.clock.advance(500);
          return t.state(path);
        },
        { timeout: 2000 },
      )
      .toBe('present');
  };
  await observe(t.root);
  const next = await t.change();
  await observe(next);
  await expect.poll(() => handles.has(t.root)).toBe(false);
  expect(t.state(join(t.root, 'notice.md'))).toBe('present');
});
