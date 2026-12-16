import { describe, expect, it } from 'vitest';
import { meta } from '@koda/contracts/rpc';
import { connectionMeta } from '@koda/contracts/connection-meta';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { LEGS } from './transport';

// L28 §5.4. Both test builds include the three test hooks.
const pending = new Set(Object.keys(connectionMeta));
for (const leg of LEGS) {
  const expected = Object.entries(meta)
    .filter(([path]) => leg.name === 'mock' || !pending.has(path))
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
        expect(expected).toHaveLength(leg.name === 'mock' ? 360 : 306);
        expect(pending.size).toBe(54);
        expect(
          Object.entries(meta)
            .filter(([, m]) => m.since === '0.6')
            .map(([name]) => name)
            .sort(),
        ).toEqual([...pending].sort());
        expect([...hello.capabilities].sort()).toEqual(expected);
        if (leg.name === 'mock') return;
        await expect(backend.client.mcp.listServers({})).rejects.toMatchObject({
          code: 'rpc.not_found',
        });
        await expect(backend.client.integrations.list({})).rejects.toMatchObject({
          code: 'rpc.not_found',
        });
      } finally {
        await backend.close();
      }
    }, 30_000);
  });
}
