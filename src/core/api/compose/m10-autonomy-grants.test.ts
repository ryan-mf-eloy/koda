import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { findIn, fire, give, indexOf, optIn, vaultOf } from './m10-autonomy-fixture';
import {
  connectAccount,
  fakeIssuer,
  giveNaming,
  grantRows,
  losePut,
  MANAGE,
} from './m10-autonomy-grants-fixture';
import { mirrorPair, said } from './m10-mirror-fixture';

/** The grants of a host (L16 §5.11, L24b §5.33.3), with a vendor that is not real. */

const TIME = { timeout: 30_000 };
const pair = mirrorPair(() => startFakeProviderServer([...defaultRoutes]));

async function withVendor(revocation: 'manual' | 'endpoint') {
  const issuer = fakeIssuer({ revocation });
  const { connections } = issuer;
  const h = await pair({ desktop: { connections }, host: { overrides: { connections } } });
  await optIn(h);
  const accountId = connectAccount(h);
  await give(h, { accountId, cron: '0 0 1 1 *' });
  const authorize = () =>
    h.t.client.integrations.authorizeHost({ id: 'gitlab', accountId, hostId: h.p.id } as never);
  return { h, issuer, accountId, authorize };
}

describe.skipIf(process.platform === 'win32')('the grants of a host', TIME, () => {
  it('L24b AC 68: a host gets a grant of its own and renews it with the desktop away', async () => {
    const { h, issuer, accountId, authorize } = await withVendor('endpoint');
    losePut(h);
    await authorize();
    await h.until(() => h.p.cores().current(h.p.id)).toBeUndefined();
    expect(grantRows(h)).toMatchObject([{ account_id: accountId, status: 'push_owed' }]);
    await h.back();
    await h.until(() => grantRows(h)[0]?.status).toBe('active');
    const { id: grantId, vault_ref: ref, revoke_secret_ref: secret } = grantRows(h)[0]!;
    expect(vaultOf(h)).toContainEqual(expect.objectContaining({ ref, kind: 'integration' }));
    // One copy stays here, closed, and only so that the grant can be ended.
    const kept = h.t.db.prepare(
      "select 'secret://' || id from secrets where owner_kind = 'host' and owner_id = ?",
    );
    expect(kept.pluck().all(grantId)).toEqual([secret]);

    const one = await giveNaming(h, accountId, ref);
    await h.away();
    await h.back();
    await h.until(() => vaultOf(h).find((entry) => entry.ref === ref)?.scope).toContain(one.id);
    await h.away();
    await h.load([said('With an account'), said('And again')]);
    expect(issuer.asked()).toEqual([]);
    const runs = await fire(h, one.id, 2);
    expect(runs.map(({ run }) => run)).toEqual(['completed', 'completed']);
    const asked = issuer.asked();
    expect(asked.length).toBeGreaterThan(1);
    // A refresh token works once, so nobody used an old one.
    expect(new Set(asked).size).toBe(asked.length);
    expect(issuer.ended()).toEqual([]);
    expect(findIn(h.p.space, 'canary')).toEqual([]);
    expect(findIn(dirname(h.t.db.name), 'refresh-canary')).toEqual([]);

    const { value } = await h.t.client.hosts.abandon({ id: h.p.id, confirm: true });
    expect(value).toMatchObject({ revoked: [{ grantId, ok: true }] });
    expect(issuer.ended()).toEqual([`host:${h.p.id}`]);
  });

  it('L24b AC 82: a grant that the host lost is authorised again and never sent from the old copy', async () => {
    const { h, issuer, authorize } = await withVendor('endpoint');
    await authorize();
    await h.until(() => grantRows(h)[0]?.status).toBe('active');
    const [old] = grantRows(h);
    await h.away();
    h.host.prepare('update host_vault set key_id = randomblob(16)').run();
    h.p.kill();
    await h.back();
    await h.until(() => indexOf(h).find(({ kind }) => kind === 'provider')?.state).toBe('present');
    expect(grantRows(h)).toMatchObject([{ id: old?.id, status: 'needs_reauthorize' }]);
    expect(vaultOf(h).map(({ kind }) => kind)).toEqual(['provider']);
    await authorize();
    await h.until(() => grantRows(h).at(-1)?.status).toBe('active');
    expect(grantRows(h).at(-1)?.id).not.toBe(old?.id);
    expect(issuer.asked()).toEqual([]);
  });

  it('L24b AC 112: a grant that only a person can end is listed after its account is gone', async () => {
    const { h, accountId, authorize } = await withVendor('manual');
    await authorize();
    await h.until(() => grantRows(h)[0]?.status).toBe('active');
    const grantId = grantRows(h)[0]?.id ?? '';
    await h.away();
    const { hosts, integrations } = h.t.client;
    await integrations.disconnectAccount({ id: 'gitlab', accountId } as never);
    expect(h.t.db.prepare('select count(*) from integration_accounts').pluck().get()).toBe(0);
    const [owed] = await hosts.owed({});
    expect(owed?.oauthGrants).toEqual([
      {
        ...{ grantId, vendor: 'gitlab', accountLabel: 'Work', status: 'revoke_owed' },
        ...{ revocable: 'manual', manualUrl: MANAGE },
      },
    ]);
    await integrations.confirmHostGrantRevoked({ grantId } as never);
    expect((await hosts.owed({})).flatMap(({ oauthGrants }) => oauthGrants)).toEqual([]);
    // The entry on the host is still owed, and goes at the next link.
    await h.back();
    await h.until(() => vaultOf(h).map(({ kind }) => kind)).toEqual(['provider']);
    expect(await hosts.owed({})).toEqual([]);
  });
});
