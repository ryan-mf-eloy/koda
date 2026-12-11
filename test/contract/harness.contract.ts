import { relative, isAbsolute } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { realTransport, REAL_CORE_LEG } from './transport';

/**
 * The harness itself (L28 §5.4). The module suites run against the `mock` and `real` transports
 * of `test/contract/transport.ts`.
 */
describe('contract harness', () => {
  it('runs in Node and resolves @koda/contracts', () => {
    expect(CONTRACT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.skipIf(!REAL_CORE_LEG)(
    'the real Core runs with a temp home: agent folders never land under the user’s ~/Koda',
    async () => {
      const backend = await realTransport('team');
      try {
        const home = backend.home;
        expect(home).toBeDefined();
        const page = await backend.client.agents.list({});
        expect(page.items.length).toBeGreaterThan(0);
        for (const row of page.items) {
          const agent = await backend.client.agents.get({ id: row.id });
          const rel = relative(home ?? '', agent.storage.outputDir);
          expect(rel.startsWith('..') || isAbsolute(rel), agent.storage.outputDir).toBe(false);
          expect(rel.split(/[\\/]/).slice(0, 2)).toEqual(['Koda', 'agents']);
        }
      } finally {
        await backend.close();
      }
    },
    30_000,
  );
});
