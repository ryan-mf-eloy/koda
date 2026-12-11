import { isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import {
  META_DEFAULTS,
  capabilities,
  defineAccessFor,
  isAtLeastAsStrict,
  meta,
  pendingMeta,
  procedureMeta,
  resolveMeta,
  type ProcedureMeta,
} from './meta';
import * as feed from './rpc/feed';
import * as system from './rpc/system';
import { isValidTopic } from './topics';

/** The L01 procedures as `rpc/index.ts` will expose them once the coordinator wires them. */
const l01Router = {
  system: {
    ping: system.ping,
    info: system.info,
    boot: system.boot,
    hello: system.hello,
    health: system.health,
    activity: system.activity,
    leaveSafeMode: system.leaveSafeMode,
    v1: system.v1,
  },
  feed: { changes: feed.changes },
  streams: { cancel: feed.cancel, ack: feed.ack },
};

function procedurePaths(router: object, prefix = ''): string[] {
  return Object.entries(router).flatMap(([key, value]: [string, unknown]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isContractProcedure(value)) return [path];
    return typeof value === 'object' && value !== null ? procedurePaths(value, path) : [];
  });
}

const all: Record<string, ProcedureMeta> = { ...meta, ...pendingMeta };

describe('procedure metadata (L01 §3.2)', () => {
  it('declares exactly the L01 M1 procedures of rpc/system.ts and rpc/feed.ts', () => {
    expect(procedurePaths(l01Router).sort()).toEqual(Object.keys(all).sort());
    for (const path of Object.keys(pendingMeta)) expect(Object.keys(meta)).not.toContain(path);
  });

  it('gives every non-local-only procedure a device scope (L01 §10.10)', () => {
    for (const [path, m] of Object.entries(all)) {
      if (m.access !== 'local-only')
        expect(m.scope, path).toMatch(/^(read|chat|approve|manage|observe)$/);
    }
  });

  it('tags the frozen subset and the draining controls', () => {
    expect(pendingMeta['system.v1.version'].frozen).toBe('system.v1');
    expect(pendingMeta['system.v1.metrics'].frozen).toBe('system.v1');
    expect(resolveMeta(pendingMeta['streams.ack'])).toMatchObject({
      idempotent: true,
      allowedWhileDraining: true,
      sensitive: false,
    });
    expect(resolveMeta(pendingMeta['streams.cancel']).allowedWhileDraining).toBe(true);
    expect(resolveMeta(pendingMeta['system.leaveSafeMode']).access).toBe('local-only');
  });

  it('applies the defaults of the L01 §3.2 table', () => {
    const query = resolveMeta({ kind: 'query', access: 'local-only', since: '0.2' });
    expect(query).toMatchObject({
      scope: null,
      accessFor: null,
      idempotent: true,
      sensitive: false,
      heavy: false,
      allowedWhileDraining: false,
      maxInputBytes: META_DEFAULTS.maxInputBytes,
      timeoutMs: 30_000,
      frozen: null,
      principals: [],
    });
    expect(query.topics({})).toEqual([]);
    const command = resolveMeta({
      kind: 'command',
      access: 'remote-allowed',
      scope: 'manage',
      since: '0.2',
    });
    expect(command).toMatchObject({ idempotent: false, timeoutMs: 60_000, scope: 'manage' });
    const stream = resolveMeta({
      kind: 'stream',
      access: 'remote-allowed',
      scope: 'read',
      since: '0.2',
    });
    expect(stream.timeoutMs).toBeNull();
    expect(META_DEFAULTS.maxInputBytes).toBe(1024 * 1024);
  });

  it('orders access strictness local-only > remote-with-approval > remote-allowed', () => {
    expect(isAtLeastAsStrict('local-only', 'remote-allowed')).toBe(true);
    expect(isAtLeastAsStrict('remote-with-approval', 'remote-allowed')).toBe(true);
    expect(isAtLeastAsStrict('remote-allowed', 'remote-allowed')).toBe(true);
    expect(isAtLeastAsStrict('remote-allowed', 'remote-with-approval')).toBe(false);
    expect(isAtLeastAsStrict('remote-with-approval', 'local-only')).toBe(false);
  });

  it('types accessFor and topics functions with their parsed input', () => {
    const accessFor = defineAccessFor<{ mode: string }, { mode: string }>((input, stored) =>
      input.mode > stored.mode ? 'local-only' : 'remote-allowed',
    );
    expect(accessFor({ mode: 'b' }, { mode: 'a' }, 'device:dev_x')).toBe('local-only');
    expect(accessFor({ mode: 'a' }, { mode: 'b' }, 'device:dev_x')).toBe('remote-allowed');
    for (const m of Object.values(all)) {
      for (const topic of resolveMeta(m).topics({})) expect(isValidTopic(topic)).toBe(true);
    }
  });

  it('advertises only wired procedures as capabilities', () => {
    expect(capabilities()).toContain('system.boot@0.1');
    expect(capabilities().some((c) => c.startsWith('streams.'))).toBe(false);
    expect(procedureMeta('system.info')?.access).toBe('local-only');
    expect(procedureMeta('system.hello')).toBeUndefined();
    expect(procedureMeta('toString')).toBeUndefined();
  });
});
