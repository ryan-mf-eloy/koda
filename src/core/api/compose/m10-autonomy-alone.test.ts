import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { RUN_FIXTURES } from '../../../../test/fixtures/runs';
import { reconciledOf } from '../compose';
import {
  bundleOf,
  findIn,
  fire,
  firedBy,
  give,
  HOUR,
  indexOf,
  install,
  optIn,
  pass,
  policyOf,
  vaultOf,
  type Pair,
} from './m10-autonomy-fixture';
import { mirrorPair, said } from './m10-mirror-fixture';

/** What stops a host that is alone (L24b §5.33.2, §5.33.3, §5.33.8). */

const TIME = { timeout: 30_000 };
const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));
const keyFile = (h: Pair) => join(h.p.space, 'vault.key');
const ready = (h: Pair) => h.until(() => indexOf(h)[0]?.state).toBe('present');
const runsOf = (h: Pair, id: string) => firedBy(h, id).filter(({ run_id }) => run_id !== null);

/** The next reconcile, as far as a lease and a stop go. Package E1 sends the real one. */
function reconcile(h: Pair, leaseUntil: number | null): void {
  h.host.prepare('update link_installs set lease_until = ?').run(leaseUntil);
  reconciledOf(h.p.host.core);
}

describe.skipIf(process.platform === 'win32')('what stops a host that is alone', TIME, () => {
  it('fires nothing after the lease, and a run that waited then stays for the person', async () => {
    const h = await pair();
    await optIn(h);
    const one = await give(h, { leaseUntil: h.p.host.clock.now() + 1.5 * HOUR });
    await ready(h);
    await h.away();
    await h.load(RUN_FIXTURES.writeNeedsApproval.turns);
    await pass(h, HOUR);
    await h.until(() => firedBy(h, one.id)[0]?.run).toBe('waiting_approval');
    await pass(h, 4 * HOUR);
    await h.until(() => firedBy(h, one.id)[0]?.run).toBe('paused');
    expect(runsOf(h, one.id)).toHaveLength(1);
    // What it was trusted with is still there: that has a time of its own.
    expect(vaultOf(h)).toHaveLength(1);
    await h.back();
    reconcile(h, null);
    await pass(h, 60_000);
    expect(firedBy(h, one.id)[0]?.run).toBe('paused');
  });

  it('deletes what it was trusted with when no desktop comes, and gets it again from the next', async () => {
    const h = await pair();
    await optIn(h, { orphanDays: 1, maxOfflineDays: null });
    const one = await give(h, { cron: '0 */6 * * *' });
    await ready(h);
    await h.away();
    await h.load(Array.from({ length: 9 }, () => said('Quiet')));
    await fire(h, one.id, 3, 6 * HOUR);
    await pass(h, 12 * HOUR);
    expect(existsSync(keyFile(h))).toBe(false);
    expect(vaultOf(h)).toEqual([]);
    const known = runsOf(h, one.id).length;
    await pass(h, 24 * HOUR);
    expect(runsOf(h, one.id)).toHaveLength(known);

    await h.back();
    await ready(h);
    const told = h.t.db.prepare(
      "select count(*) from events where name = 'host.vault_orphan_deleted'",
    );
    expect(told.pluck().get()).toBe(1);
    expect(existsSync(keyFile(h))).toBe(true);
    expect(findIn(h.p.space, h.t.providerKey)).toEqual([]);
    // Entries alone start nothing. The reconcile after them does.
    await pass(h, 6 * HOUR);
    expect(runsOf(h, one.id)).toHaveLength(known);
    reconcile(h, null);
    await h.away();
    await pass(h, 6 * HOUR);
    await h.until(() => runsOf(h, one.id).length).toBeGreaterThan(known);
  });

  it('fires nothing while it is stopped, and nothing for an agent that no policy names', async () => {
    const h = await pair();
    const bundle = await bundleOf(h);
    await optIn(h);
    const one = await give(h, { bundle });
    await ready(h);
    const { call } = h.p.cores().current(h.p.id)!;
    const policy = policyOf(bundle, h.t.clock.now() + 1);
    const told = {
      ...{ enabled: true, orphanAfterMs: null, envelope: { agentDay: {}, workspaceMonth: 0 } },
    };
    await call.hostlink.autonomy.set({ ...told, policy: { ...policy, agents: [] } });
    // An older one that names the agent again does not bring it back.
    await call.hostlink.autonomy.set({ ...told, policy: { ...policy, at: policy.at - 1 } });
    await h.away();
    await pass(h, 2 * HOUR);
    expect(runsOf(h, one.id)).toEqual([]);

    await h.t.client.guardrails.engageKillSwitch({});
    await h.back();
    await h.away();
    await pass(h, 2 * HOUR);
    expect(runsOf(h, one.id)).toEqual([]);
  });

  it('L03 AC 31: a run gets the entries of its own automation, also when a row was changed', async () => {
    const h = await pair();
    const bundle = await bundleOf(h);
    await optIn(h);
    const mine = await give(h, { bundle });
    await ready(h);
    const other = await install(h, { bundle });
    await h.away();
    await h.load([said('For the first'), said('Again')]);
    await pass(h, HOUR);
    await h.until(() => firedBy(h, mine.id)[0]?.run).toBe('completed');
    await h
      .until(() => firedBy(h, other.id)[0])
      .toMatchObject({
        ...{ run: 'held', hold_reason: 'credentials' },
      });
    // Somebody with the database gives the row another name. It does not open under that.
    h.host.prepare("update host_vault set ref = ref || 'x'").run();
    await pass(h, HOUR);
    await h.until(() => firedBy(h, mine.id)[1]?.hold_reason).toBe('credentials');
    expect(findIn(h.p.space, h.t.providerKey)).toEqual([]);
  });
});
