import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toKodaError } from '@koda/contracts/errors';
import { createInProcessClient, fakeHostBridge, openTestCore } from '../api/testing';
import { KodaError } from '../kernel';
import { tempDir, testKernel } from '../kernel/testing';
import type { WipeParticipants } from './ports';
import { truncateResults } from './wipe';

let kernel: ReturnType<typeof testKernel>;
let data: ReturnType<typeof tempDir>;
let tmp: ReturnType<typeof tempDir>;
let calls: string[];

const participants = (): WipeParticipants => ({
  stopWork: () => void calls.push('stopWork'),
  removeVendorHooks: () => {
    calls.push('removeVendorHooks');
    return Promise.resolve([
      { step: 'revoke', target: 'hook:github', ok: false, errorKey: 'wipe.remove_by_hand' },
    ]);
  },
  mcpRevokeAll: () => {
    calls.push('mcpRevokeAll');
    return Promise.reject(new KodaError('core.no_host'));
  },
  integrationsRevokeAll: () => {
    calls.push('integrationsRevokeAll');
    return Promise.resolve([{ step: 'revoke', target: 'acc_1', ok: true }]);
  },
  devicesRevokeAll: () => {
    calls.push('devicesRevokeAll');
    return Promise.resolve([]);
  },
  hostsWipeRemoteData: () => {
    calls.push('hostsWipeRemoteData');
    return Promise.resolve([{ step: 'hosts', target: 'hst_1', ok: true }]);
  },
});

function boot() {
  const restarts: string[] = [];
  const bridge = fakeHostBridge({
    'os.confirm': () => ({ confirmed: true }),
    'loginItem.remove': () => ({ ok: true, method: 'test' }),
    'power.cancelAllWakes': () => ({ ok: true, removed: 2 }),
  });
  const t = openTestCore({}, data.path, {
    ports: { clock: kernel.clock, ids: kernel.ids, hostBridge: bridge },
    storage: {
      restart: { request: (reason) => restarts.push(reason) },
      participants: participants(),
      secrets: {
        forget: () => void calls.push('vault.forget'),
        exportExcludedTables: () => [],
      },
      osTmpDir: tmp.path,
    },
  });
  return { t, client: createInProcessClient(t.core), bridge, restarts };
}

function meta(key: string): unknown {
  const conn = new Database(join(data.path, 'koda.db'), { readonly: true });
  try {
    const row = conn.prepare('select value from kernel_meta where key = ?').pluck().get(key);
    return typeof row === 'string' ? JSON.parse(row) : row;
  } finally {
    conn.close();
  }
}

beforeEach(() => {
  kernel = testKernel();
  data = tempDir();
  tmp = tempDir();
  calls = [];
});
afterEach(() => {
  data.cleanup();
  tmp.cleanup();
});

/** A data dir with a setting, owned files of several kinds, two logs and workspace files. */
function populated() {
  const a = boot();
  const ws = join(tmp.path, 'ws');
  a.t.core.settings.set('workspaceFolder', ws, 'system');
  a.t.core.settings.set('theme', 'dark', 'system');
  for (const dir of ['crash/outbox', 'mcp/runtime', 'cache/agents/agt_1']) {
    mkdirSync(join(data.path, dir), { recursive: true });
    writeFileSync(join(data.path, dir, 'f'), 'x');
  }
  writeFileSync(join(data.path, 'logs', 'core-2025-12-30.log'), 'old');
  writeFileSync(join(data.path, 'logs', 'core-2026-01-01.log'), 'today');
  mkdirSync(join(ws, 'agents', 'scout'), { recursive: true });
  writeFileSync(join(ws, 'agents', 'scout', 'AGENT.md'), '# scout');
  return { ...a, ws };
}

describe('storage.wipe (L02 §5.11)', () => {
  it('L02 AC 14: fresh instance, only DB, lock and today’s log; ports in order; failure listed', async () => {
    const { t, client, ws, restarts } = populated();
    const instance = meta('instance.id');
    const epoch = meta('data.epoch');
    const { value } = await client.storage.wipe({ confirm: 'delete-all' });
    expect(restarts).toEqual(['wipe']);
    expect(calls).toEqual([
      'stopWork',
      'removeVendorHooks',
      'mcpRevokeAll',
      'integrationsRevokeAll',
      'devicesRevokeAll',
      'hostsWipeRemoteData',
      'vault.forget',
    ]);
    expect(value.results).toContainEqual({
      step: 'revoke',
      target: 'mcp',
      ok: false,
      errorKey: 'core.no_host',
    });
    expect(value.results).toContainEqual({
      step: 'revoke',
      target: 'hook:github',
      ok: false,
      errorKey: 'wipe.remove_by_hand',
    });
    const left = readdirSync(data.path).filter((n) => !/^koda\.(db|lock)/.test(n));
    expect(left.sort()).toEqual(['koda.replace.json', 'logs']);
    expect(value.results.filter((r) => r.target.startsWith('koda.'))).toEqual([
      { step: 'database', target: 'koda.db', ok: true },
    ]);
    expect(readdirSync(join(data.path, 'logs'))).toEqual(['core-2026-01-01.log']);
    expect(readFileSync(join(data.path, 'logs', 'core-2026-01-01.log'), 'utf8')).toBe('');
    expect(existsSync(join(ws, 'agents', 'scout', 'AGENT.md'))).toBe(true);
    t.close();

    const b = boot();
    expect(b.t.core.settings.get('theme')).toBeUndefined();
    // L26 AC 14: the fresh database has no launch-at-login value of its own.
    expect(b.t.core.settings.get('launchAtLogin')).toBeUndefined();
    b.t.close();
    expect(meta('instance.id')).not.toBe(instance);
    expect(meta('data.epoch')).not.toBe(epoch);
    const conn = new Database(join(data.path, 'koda.db'), { readonly: true });
    const event = conn
      .prepare("select payload from events where name = 'storage.wiped'")
      .pluck()
      .get() as string;
    conn.close();
    expect(JSON.parse(event)).toEqual({ results: value.results });
  });

  it('L26 AC 14: alsoWorkspaceFiles deletes <workspace>/agents; no confirm token fails', async () => {
    const { t, client, ws } = populated();
    const missing = await client.storage
      .wipe({} as unknown as { confirm: 'delete-all' })
      .catch((e: unknown) => toKodaError(e));
    expect(missing).toMatchObject({ code: 'rpc.invalid_input' });
    expect(calls).toEqual([]);
    await client.storage.wipe({ confirm: 'delete-all', alsoWorkspaceFiles: true });
    expect(existsSync(join(ws, 'agents'))).toBe(false);
    t.close();
  });

  it('L02 AC 32: calls loginItem.remove and power.cancelAllWakes; deletes outbox and runtime', async () => {
    const { t, client, bridge } = populated();
    await client.storage.wipe({ confirm: 'delete-all' });
    const methods = bridge.calls.map((c) => c.method);
    expect(methods).toContain('loginItem.remove');
    expect(methods).toContain('power.cancelAllWakes');
    expect(existsSync(join(data.path, 'crash', 'outbox'))).toBe(false);
    expect(existsSync(join(data.path, 'mcp', 'runtime'))).toBe(false);
    expect(calls.indexOf('removeVendorHooks')).toBeLessThan(calls.indexOf('mcpRevokeAll'));
    expect(calls.indexOf('removeVendorHooks')).toBeLessThan(calls.indexOf('integrationsRevokeAll'));
    t.close();
  });

  it('L02 AC 14: a device: principal fails rpc.forbidden and changes nothing', async () => {
    const { t } = populated();
    const device = createInProcessClient(t.core, 'device:dev_01JF0000000000000000000000');
    const error = await device.storage
      .wipe({ confirm: 'delete-all' })
      .catch((e: unknown) => toKodaError(e));
    expect(error).toMatchObject({ code: 'rpc.forbidden' });
    expect(calls).toEqual([]);
    expect(existsSync(join(data.path, 'crash', 'outbox', 'f'))).toBe(true);
    t.close();
  });

  it('L02 AC 14: results past 256 rows or 16 KiB keep failures first and end with a count', () => {
    const rows = Array.from({ length: 400 }, (_, i) => ({
      step: 'delete',
      target: `t${i}`,
      ok: i % 100 !== 0,
    }));
    const fitted = truncateResults(rows);
    expect(fitted.length).toBeLessThanOrEqual(256);
    expect(fitted.slice(0, 4).every((r) => !r.ok)).toBe(true);
    const last = fitted.at(-1);
    expect(last?.step).toBe('truncated');
    expect(Number(last?.target) + fitted.length - 1).toBe(400);
  });
});
