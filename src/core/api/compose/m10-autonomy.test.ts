import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { bundleOf, findIn, fire, install, policyOf } from './m10-autonomy-fixture';
import { mirrorPair, said } from './m10-mirror-fixture';

/** A host that fires an installed automation while its desktop is away (L24b §5.33). */

const TIME = { timeout: 30_000 };
const CANARY = 'sk-ant-canary-0001';
const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));

describe.skipIf(process.platform === 'win32')('a host on its own', TIME, () => {
  it('fires on time with the desktop away, with a key from its vault', async () => {
    const h = await pair();
    const bundle = await bundleOf(h);
    const { call } = h.p.cores().current(h.p.id)!;
    const told = {
      ...{ enabled: true, orphanAfterMs: null, envelope: { agentDay: {}, workspaceMonth: 0 } },
      policy: policyOf(bundle, h.t.clock.now()),
    };
    expect(await call.hostlink.autonomy.set(told)).toEqual({ ok: true, vaultKey: 'created' });
    const one = await install(h, { bundle });
    for (const { ref, kind } of bundle.credentialRefs)
      await call.hostlink.vault.put({
        ref,
        kind: kind as 'provider',
        value: CANARY,
        scope: [one.id as never],
      });
    await call.hostlink.autonomy.set(told);
    await h.away();
    await h.load([said('All quiet'), said('Still quiet')]);
    const fired = { status: 'success', run: 'completed', kind: 'autonomous' };
    expect(await fire(h, one.id, 2)).toMatchObject([
      {
        ...fired,
        install_id: one.installId,
        occurrence_key: expect.stringMatching(/^s:/) as string,
      },
      { ...fired, install_id: one.installId },
    ]);
    expect(findIn(h.p.space, CANARY)).toEqual([]);
    const opened = h.host
      .prepare("select payload from events where name = 'host.vault_used'")
      .pluck();
    expect(opened.all()).toHaveLength(2);
  });
});
