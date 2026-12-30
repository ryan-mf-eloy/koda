import { describe, expect, it } from 'vitest';
import { meta } from '@koda/contracts/rpc';
import { connectionMeta } from '@koda/contracts/connection-meta';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { m6 } from './matrix';
import { LEGS } from './transport';

// L28 §5.4. Both test builds include the three test hooks.

/** Declared by a freeze and not served yet. A work package that serves one takes it out of here. */
/** B1 and B2 of M10 serve the hosts, their links and what goes over them. */
const LINKS =
  /^hosts\.(archive|browse|confirmProxyCommand|connect|create|disconnect|forget|forwards\.(close|list|open)|get|installCore|installRuntime|job|list|metrics|probe|reattachMirror|resolveDeferred|sshConfigAliases|test|trustKey|update|updateCore)$/;
/** A1 and A2 of M10 serve the way in: the server, the pairing, the devices and their push. */
const WAY_IN = /^remote\./;
/** C4 of M10 serves "Run on its own" and what is left on a host. */
const ALONE =
  /^(automations\.hostCopies|hosts\.(abandon|autonomyStatus|owed|setAutonomy|takeOverAutomation))$/;
/** D1b of M10 serves the switch that lets a sign-in leave for the browser of a host. */
const SIGN_INS = /^secrets\.setAllowOnHosts$/;
/** What only a phone calls. The mock is the window of the computer, so it does not serve these. */
const PHONE_ONLY =
  /^remote\.(verify|pairing\.(claim|registerWebauthn)|devices\.registerWebauthn|push\.(subscribe|unsubscribe))$/;
const SERVES = [LINKS, WAY_IN, ALONE, SIGN_INS, /^code\.cloneOnHost$/];
const served = (path: string) => SERVES.some((area) => area.test(path));
const MISSING: Record<string, (path: string, since: string) => boolean> = {
  mock: (path, since) => since === '0.11' && (!served(path) || PHONE_ONLY.test(path)),
  real: (path, since) => since === '0.11' && !served(path),
};
const SERVED: Record<string, number> = { mock: 621, real: 627 };
const connections = new Set(Object.keys(connectionMeta));
for (const leg of LEGS) {
  const missing = MISSING[leg.name];
  const expected = Object.entries(meta)
    .filter(([path, { since }]) => !missing?.(path, since))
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
        expect(Object.keys(meta)).toHaveLength(627);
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
