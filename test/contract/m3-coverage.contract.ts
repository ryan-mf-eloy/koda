import { describe, expect, it } from 'vitest';
import { meta } from '@koda/contracts/rpc';
import { connectionMeta } from '@koda/contracts/connection-meta';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { m6 } from './matrix';
import { LEGS } from './transport';

// L28 §5.4. Both test builds include the three test hooks.
/** The families of M7 that the mock serves. Each client owner adds its own. */
const M7_ON_MOCK = new Set(['tasks', 'workflow', 'taskSources']);

/** Declared by a freeze and not served yet. A work package that serves one takes it out of here. */
/** K1 serves the browser half of M9. */
const DESKTOP = /^computer\.(live|resume|status|stop|(permissions|sessions|takeover)\..+)$/;
/** B1 and B2 of M10 serve the hosts, their links and what goes over them. */
const LINKS =
  /^hosts\.(archive|browse|confirmProxyCommand|connect|create|disconnect|forget|forwards\.(close|list|open)|get|list|metrics|probe|sshConfigAliases|test|trustKey|update)$/;
/^hosts\.(archive|confirmProxyCommand|connect|create|disconnect|forget|get|list|probe|sshConfigAliases|test|trustKey|update)$/;
/** A1 of M10 serves the way in: the server, the pairing and the devices. */
const WAY_IN =
  /^remote\.(configure|disable|enable|status|pairing\.(approve|claim|reject|result|start)|devices\.(list|renew|revoke|update))$/;
const MISSING: Record<string, (path: string, since: string) => boolean> = {
  mock: (path, since) =>
    ['0.10', '0.11'].includes(since) ||
    (since === '0.8' && !M7_ON_MOCK.has(path.split('.')[0] ?? '')),
  real: (path, since) =>
    (since === '0.11' && !LINKS.test(path) && !WAY_IN.test(path)) || DESKTOP.test(path),
};
const SERVED: Record<string, number> = { mock: 507, real: 593 };
const connections = new Set(Object.keys(connectionMeta));
for (const leg of LEGS) {
  const expected = Object.entries(meta)
    .filter(([path, { since }]) => !MISSING[leg.name]?.(path, since))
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
        expect(Object.keys(meta)).toHaveLength(626);
        expect(expected).toHaveLength(SERVED[leg.name] ?? 0);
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
