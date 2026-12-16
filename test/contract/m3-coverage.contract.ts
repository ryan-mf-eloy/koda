import { describe, expect, it } from 'vitest';
import { meta } from '@koda/contracts/rpc';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { LEGS } from './transport';

// L28 §5.4. Both test builds include the three test hooks. M4 owns the remaining storage commands.
const deferred = new Set(['storage.importAgents', 'storage.recount']);
const expected = Object.entries(meta)
  .filter(([path]) => !deferred.has(path))
  .map(([path, { since }]) => `${path}@${since}`)
  .sort();

for (const leg of LEGS) {
  describe.skipIf(!leg.enabled)(`M3 capabilities on the ${leg.name} Core`, () => {
    it('L30 AC 2: advertises every M0–M3 procedure at its contract version', async () => {
      const backend = await leg.factory('empty');
      try {
        const hello = await backend.client.system.hello({
          contractVersion: CONTRACT_VERSION,
          client: { kind: 'dev', version: '1' },
        });
        expect([...hello.capabilities].sort()).toEqual(expected);
      } finally {
        await backend.close();
      }
    }, 30_000);
  });
}
