import { isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import { meta } from '../meta';
import { contract } from './index';

function procedurePaths(router: object, prefix = ''): string[] {
  return Object.entries(router).flatMap(([key, value]: [string, unknown]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (isContractProcedure(value)) return [path];
    return typeof value === 'object' && value !== null ? procedurePaths(value, path) : [];
  });
}

describe('contract', () => {
  it('has metadata (kind and access) for exactly its procedures (L01 §10.10, L30 §10.24)', () => {
    expect(procedurePaths(contract).sort()).toEqual(Object.keys(meta).sort());
    for (const m of Object.values(meta)) {
      expect(m.kind).toMatch(/^(query|command|stream)$/);
      expect(m.access).toMatch(/^(local-only|remote-allowed|remote-with-approval)$/);
    }
  });
});
