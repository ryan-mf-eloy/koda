import { describe, expect, it } from 'vitest';
import { meta } from '@koda/contracts/rpc';
import { connectionMeta } from '@koda/contracts/connection-meta';
import { CONTRACT_VERSION } from '@koda/contracts/version';
import { m6 } from './matrix';
import { LEGS } from './transport';

// L28 §5.4. Both test builds include the three test hooks.

/** Declared by a freeze and not served yet. A work package that serves one takes it out of here. */
/** Packages D1 and U1 of M11 name here what they serve. */
const SERVES: RegExp[] = [
  /^diagnostics\./,
  /^updates\./,
  /^app\.(exportDiagnostics|crashUploadStatus|previewCrashEnvelope|prepareRemoval)$/,
];
const served = (path: string) => SERVES.some((area) => area.test(path));
/** What only a phone calls. The mock is the window of the computer, so it does not serve these. */
const PHONE_ONLY =
  /^remote\.(verify|pairing\.(claim|registerWebauthn)|devices\.registerWebauthn|push\.(subscribe|unsubscribe))$/;
const MISSING: Record<string, (path: string, since: string) => boolean> = {
  mock: (path, since) => PHONE_ONLY.test(path) || (since === '0.12' && !served(path)),
  real: (path, since) => since === '0.12' && !served(path),
};
const SERVED: Record<string, number> = { mock: 635, real: 641 };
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
        expect(Object.keys(meta)).toHaveLength(641);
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
