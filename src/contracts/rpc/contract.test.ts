import { isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import { resolveMeta, type ProcedureMeta } from '../procedure-meta';
import { isValidTopic } from '../topics';
import { contract } from './index';
import { meta } from './meta';

function procedurePaths(router: object, prefix = ''): string[] {
  return Object.entries(router).flatMap(([key, value]: [string, unknown]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isContractProcedure(value)) return [path];
    return typeof value === 'object' && value !== null ? procedurePaths(value, path) : [];
  });
}

const paths = procedurePaths(contract);
const all: Record<string, ProcedureMeta> = meta;

function countBy(list: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of list) {
    const ns = p.split('.')[0] ?? p;
    out[ns] = (out[ns] ?? 0) + 1;
  }
  return out;
}

describe('contract', () => {
  it('has metadata for every procedure and no metadata without a procedure (L01 §10.10, L30 §10.24)', () => {
    const metaPaths = Object.keys(meta);
    expect(paths.filter((p) => !metaPaths.includes(p))).toEqual([]);
    expect(metaPaths.filter((p) => !paths.includes(p))).toEqual([]);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('declares kind, access and a scope for every non-local-only procedure', () => {
    for (const [path, m] of Object.entries(all)) {
      expect(m.kind, path).toMatch(/^(query|command|stream)$/);
      expect(m.access, path).toMatch(/^(local-only|remote-allowed|remote-with-approval)$/);
      if (m.access !== 'local-only')
        expect(resolveMeta(m).scope, path).toMatch(/^(read|chat|approve|manage|observe)$/);
      expect(m.since, path).toMatch(/^\d+\.\d+$/);
    }
  });

  it('only lists topics in the L01 §5.8 grammar', () => {
    for (const [path, m] of Object.entries(all)) {
      const topics = resolveMeta(m).topics;
      if (m.kind !== 'query' && m.topics) throw new Error(`${path}: topics on a ${m.kind}`);
      // Topic functions that read the input are called with a plausible id.
      for (const topic of topics({ id: 'agt_01J0000000000000000000000A' }))
        expect(isValidTopic(topic), `${path}: ${topic}`).toBe(true);
    }
  });

  it('has the M1 and M2 procedure count per namespace (m1/m2-work-breakdown §2.2)', () => {
    expect(countBy(paths)).toEqual({
      system: 9,
      feed: 1,
      streams: 2,
      vault: 6,
      secrets: 8,
      folders: 3,
      audit: 1,
      agents: 23,
      onboarding: 4,
      conversations: 10,
      settings: 8,
      profile: 3,
      app: 4,
      search: 2,
      inbox: 7,
      storage: 15,
      jobs: 1,
      providers: 28,
    });
    expect(paths).toHaveLength(135);
  });
});
