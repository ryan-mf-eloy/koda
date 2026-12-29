import { describe, expect, it } from 'vitest';
import { meta } from '@koda/contracts/rpc';
import { connectionMeta } from '@koda/contracts/connection-meta';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { m6 } from './matrix';
import { LEGS } from './transport';

// L28 §5.4. Both test builds include the three test hooks.
/** Declared by a freeze. A work package that serves one of these moves it into the check. */
const FROZEN = ['0.8', '0.9', '0.10', '0.11'];
const connections = new Set(Object.keys(connectionMeta));
for (const leg of LEGS) {
  const expected = Object.entries(meta)
    .filter(([, { since }]) => !FROZEN.includes(since))
    .map(([path, { since }]) => `${path}@${since}`)
    .sort();

  describe.skipIf(!leg.enabled)(`Connection capabilities on the ${leg.name} Core`, () => {
    it('L30 AC 2: advertises every implemented procedure at its contract version', async () => {
      const backend = await leg.factory('empty');
      try {
        const hello = await backend.client.system.hello({
          contractVersion: CONTRACT_VERSION,
          client: { kind: 'dev', version: '1' },
        });
        expect(Object.keys(meta)).toHaveLength(625);
        expect(expected).toHaveLength(449);
        expect(m6.size).toBe(88);
        expect(
          Object.entries(meta)
            .filter(([, m]) => m.since === '0.7')
            .map(([name]) => name)
            .sort(),
        ).toEqual([...m6].sort());
        expect(connections.size).toBe(55);
        expect(
          Object.entries(meta)
            .filter(([, m]) => m.since === '0.6')
            .map(([name]) => name)
            .sort(),
        ).toEqual([...connections].sort());
        expect([...hello.capabilities].sort()).toEqual(expected);
      } finally {
        await backend.close();
      }
    }, 30_000);
  });
}
