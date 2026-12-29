import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KodaClient } from '@koda/contracts/rpc';
import { localWork } from './m8-work';
import { LEGS, type ContractBackend } from './transport';

/**
 * Automations on a host (L18 §3.2, §5.13.1) as this build has them: no computer can take one until
 * M10 brings remote hosts. Both commands exist and say so, and the automation stays where it was.
 */
for (const leg of LEGS) {
  // The mock serves nothing of contract 0.8 (P4).
  describe.skipIf(!leg.enabled || leg.name === 'mock')(`hosts on the ${leg.name} Core`, () => {
    let backend: ContractBackend | undefined;
    const client = (): KodaClient => {
      if (!backend) throw new Error(`the ${leg.name} backend did not start`);
      return backend.client;
    };
    beforeAll(async () => {
      backend = await leg.factory('team');
    }, 60_000);
    afterAll(async () => {
      await backend?.close();
      backend = undefined;
    });

    it('L18 AC 41: a host without autonomy is refused, and nothing about the automation changes', async () => {
      const { agent } = await localWork(client(), 'Host bot');
      const { automations } = client();
      const { value } = await automations.create({
        name: 'Digest',
        agentId: agent.id,
        prompt: 'Write the digest',
        trigger: {
          kind: 'schedule',
          label: '',
          cron: '0 7 * * *',
          tz: 'UTC',
          missed: 'run-once',
          overlap: 'skip',
          catchUpMax: 3,
        },
        destination: { kind: 'none', label: '' },
      });
      const { id } = value;
      const before = await automations.get({ id });
      const refused = { code: 'automation.host_not_autonomous' };
      const hostId = 'hst_01KDVDNA0047C4FEZDQK8YZGKW';
      await expect(automations.installOnHost({ id, hostId })).rejects.toMatchObject(refused);
      await expect(automations.uninstallFromHost({ id })).rejects.toMatchObject(refused);
      expect(await automations.get({ id })).toEqual(before);
    });
  });
}
