import { describe, expect, it } from 'vitest';
import { CONTRACT_VERSION } from '@koda/contracts/version';

/**
 * Placeholder so the `contract` Vitest project runs (L28 §5.4). The real suites arrive per module
 * as `test/contract/<module>.contract.ts`, against the `mock` and `real` transports of
 * `test/contract/transport.ts`.
 */
describe('contract harness', () => {
  it('runs in Node and resolves @koda/contracts', () => {
    expect(CONTRACT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
