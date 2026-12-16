import type { AccountLifetime } from './lifetime';
import { isMcp } from './destination';
import * as z from 'zod';
import type { Principal } from '@koda/contracts/principal';
import type { ConnectionCaller } from '@koda/contracts/rpc/connection-service';
import { publishEvent, type WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import type { IntegrationAccountDeps as Deps } from './ports';
import { changed, activity } from './activity';
import { context, stored } from './credentials';
import { load, type Account } from './views';
import { bounded } from './adoption';

export function setDefault(d: Deps, tx: WriteTx, id: string, accountId: string, actor: Principal) {
  const row = load(d.db, accountId, id);
  if (row.is_default) return;
  tx.conn
    .prepare('UPDATE integration_accounts SET is_default=0 WHERE integration_id=? AND is_default=1')
    .run(id);
  tx.conn
    .prepare('UPDATE integration_accounts SET is_default=1 WHERE id=? AND integration_id=?')
    .run(accountId, id);
  publishEvent(d, tx, 'integration.default_changed', actor, {
    integrationId: id,
    accountId: row.id,
    actor,
  });
  changed(d.feed, tx, id);
}
function promote(d: Deps, tx: WriteTx, id: string, actor: Principal) {
  const next = tx.conn
    .prepare(
      "SELECT id FROM integration_accounts WHERE integration_id=? ORDER BY (status='connected') DESC,connected_at,id LIMIT 1",
    )
    .pluck()
    .get(id);
  if (typeof next === 'string') setDefault(d, tx, id, next, actor);
}
function hosts(d: Deps, id: string) {
  return z
    .array(z.object({ id: z.string(), revocation: z.string() }))
    .parse(
      d.db.conn
        .prepare(
          "SELECT id,revocation FROM integration_host_grants WHERE account_id=? AND status<>'revoked'",
        )
        .all(id),
    );
}
async function attemptHosts(d: Deps, accountId: string, signal: AbortSignal) {
  const revoked = new Set<string>();
  for (const grant of hosts(d, accountId)) {
    if (
      grant.revocation === 'endpoint' &&
      (await d.revokeHost(grant.id, signal).catch(() => false))
    )
      revoked.add(grant.id);
  }
  return revoked;
}
async function own(d: Deps, row: Account, signal: AbortSignal, disconnect: boolean) {
  if (row.grant_id) {
    if (!disconnect) return d.auth.revokeOnly({ accountId: row.id }, signal);
    await d.auth.revoke({ accountId: row.id });
    return true;
  }
  const { entry, method } = stored(d, row);
  if (method.type === 'none' || method.type === 'cli') return true;
  if (isMcp(entry, method)) return false;
  const result = await d.native.revoke(await context(d, row, signal));
  return result !== 'manual';
}
async function revoke(d: Deps, row: Account, disconnect: boolean) {
  const parent = new AbortController();
  const ok = await bounded(d.clock, parent.signal, 5000, (signal) =>
    own(d, row, signal, disconnect),
  ).catch(() => false);
  const revoked = await bounded(d.clock, parent.signal, 5000, (signal) =>
    attemptHosts(d, row.id, signal),
  ).catch(() => new Set<string>());
  return { ok, revoked };
}
function erase(d: Deps, tx: WriteTx, row: Account, actor: Principal, revoked: Set<string>) {
  const { integration_id: id, id: accountId } = row;
  const current = load(d.db, accountId, id);
  if (
    current.secret_ref !== row.secret_ref ||
    (current.grant_id && current.grant_id !== row.grant_id)
  )
    throw new KodaError('db.conflict');
  if (current.grant_id) d.auth.detach(tx, accountId);
  for (const grant of hosts(d, accountId)) {
    tx.conn
      .prepare(
        'UPDATE integration_host_grants SET status=?,account_label=?,updated_at=? WHERE id=? AND account_id=?',
      )
      .run(
        revoked.has(grant.id) ? 'revoked' : 'revoke_owed',
        current.name,
        d.clock.now(),
        grant.id,
        accountId,
      );
  }
  d.onAccountRemoving(tx, accountId);
  if (current.avatar_blob_id)
    d.blobs.removeRef(tx, current.avatar_blob_id, { kind: 'avatar', id: accountId });
  for (const owner of [accountId, accountId + ':api'])
    d.secrets.store.deleteOwned(tx, 'account', owner, actor);
  tx.conn
    .prepare('DELETE FROM integration_accounts WHERE id=? AND integration_id=?')
    .run(accountId, id);
  if (current.is_default) promote(d, tx, id, actor);
  publishEvent(d, tx, 'integration.account_removed', actor, {
    integrationId: id,
    accountId,
    actor,
  });
  changed(d.feed, tx, id);
}
export function removals(d: Deps, lifetime: AccountLifetime, cancel: (id: string) => void) {
  async function remove(id: string, accountId: string, caller: ConnectionCaller) {
    const actor = caller.principal;
    caller.signal?.throwIfAborted();
    const row = load(d.db, accountId, id);
    lifetime.beginRemoval(accountId);
    try {
      cancel(id);
      await d.mcp.stop(accountId);
      const { ok, revoked } = await revoke(d, row, true);
      d.db.write((tx) =>
        activity(d).system(
          tx,
          { integrationId: id, accountId },
          'revoked',
          ok ? 'success' : 'failure',
        ),
      );
      await d.policy.removeAccount(id, accountId, actor, (tx) => {
        if (actor !== caller.principal) throw new KodaError('rpc.forbidden');
        erase(d, tx, row, actor, revoked);
      });
      await d.reindex?.(id);
    } finally {
      lifetime.endRemoval(accountId);
    }
  }
  async function revokeAll() {
    const ids = z
      .array(z.string())
      .parse(d.db.conn.prepare('SELECT id FROM integration_accounts').pluck().all());
    const results = [];
    for (const id of ids) {
      const row = load(d.db, id);
      const { ok, revoked } = await revoke(d, row, false);
      const success = ok && revoked.size === hosts(d, id).length;
      results.push({
        step: 'integrations',
        target: id,
        ok: success,
        ...(success ? {} : { errorKey: 'integrations.account_expired' }),
      });
    }
    return results;
  }
  return { remove, revokeAll };
}
