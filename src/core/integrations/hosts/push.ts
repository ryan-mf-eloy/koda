import { isKodaError, type KodaError } from '../../kernel';
import { type Account, account, canCopy, check, connected, forbidden } from './account';
import { open } from './custody';
import type { HostTarget, HostDelivery, IntegrationHostDeps } from './ports';
import { reference, type Row, type Rows } from './rows';
import { credential, deliver, installation, inspect } from './transfer';

export function deliveries(deps: IntegrationHostDeps, rows: Rows) {
  const sending = new Map<string, Promise<void>>();
  async function dispatch(row: Row, signal: AbortSignal) {
    check(signal);
    if (!row.accountId || row.status !== 'push_owed') return;
    const target = { hostId: row.hostId, id: row.integrationId, accountId: row.accountId };
    const peer = installation(deps, target);
    if (!peer.online || peer.vault !== 'ready') return;
    const current = account(deps, target);
    connected(current);
    const payload =
      row.kind === 'copy'
        ? await copy(row, current, target, signal)
        : oauth(row, current, peer.scope);
    if (!payload || rows.get(row.id).status !== 'push_owed') return;
    const ref = row.ref;
    const ack = await deliver(deps, row.hostId, payload, signal);
    if (!ack || signal.aborted) return;
    deps.db.write((tx) => {
      const latest = rows.list().find((r) => r.id === row.id);
      if (latest?.status === 'push_owed' && latest.hostId === row.hostId && latest.ref === ref)
        rows.move(tx, latest, 'active');
    });
  }
  async function copy(
    row: Row,
    current: Account,
    target: HostTarget,
    signal: AbortSignal,
  ): Promise<HostDelivery | undefined> {
    const ref = row.ref;
    if (
      !canCopy(current) ||
      !current.allow_on_hosts ||
      ref !== reference(row.id, current, row.hostId)
    )
      forbidden();
    const value = await credential(deps, current, signal);
    const latest = account(deps, target);
    const fresh = installation(deps, target);
    connected(latest);
    if (
      !fresh.online ||
      fresh.vault !== 'ready' ||
      !latest.allow_on_hosts ||
      latest.generation !== current.generation ||
      rows.get(row.id).status !== 'push_owed'
    )
      return;
    return {
      method: 'hostlink.vault.put',
      input: { kind: 'copy', ref, value, scope: fresh.scope },
    };
  }
  function oauth(row: Row, current: Account, scope: string[]): HostDelivery {
    const ref = row.ref;
    const grant = open(deps, row);
    if (
      grant.issuer !== current.issuer ||
      grant.resource !== current.resource ||
      grant.externalId !== current.external_id ||
      grant.clientId !== current.client
    )
      forbidden();
    return {
      method: 'hostlink.vault.put',
      input: {
        kind: 'oauth-grant',
        ref,
        scope,
        value: grant.refreshToken,
        oauth: {
          grantId: row.id,
          tokenUrl: grant.tokenUrl,
          client: grant.clientId,
          accessExpiresAt: grant.accessExpiresAt,
        },
      },
    };
  }
  function push(row: Row, signal: AbortSignal) {
    const previous = sending.get(row.id);
    if (previous) return previous;
    const job = dispatch(row, signal).finally(() => sending.delete(row.id));
    sending.set(row.id, job);
    return job;
  }
  async function renew(row: Row, accountId: string, signal: AbortSignal) {
    const { hostId } = row;
    const { vault, scope } = inspect(deps, { id: row.integrationId, hostId, accountId });
    if (vault !== 'ready') {
      deps.db.write((tx) =>
        rows.move(tx, row, row.kind === 'copy' ? 'push_owed' : 'needs_reauthorize'),
      );
      return;
    }
    // The host keeps its own token of the same grant and only learns who may use it.
    if (row.status === 'active' && scope.length && deps.link?.rescoped?.(hostId, row.ref, scope))
      deps.db.write((tx) => rows.move(tx, row, 'push_owed'));
    await push(rows.get(row.id), signal);
  }
  async function reconnect(hostId: string, signal: AbortSignal) {
    let failed: KodaError | undefined;
    for (const row of rows.list().filter((r) => r.hostId === hostId)) {
      check(signal);
      if (!row.accountId || !['active', 'push_owed'].includes(row.status)) continue;
      try {
        await renew(row, row.accountId, signal);
      } catch (error) {
        // One account that cannot travel is its own trouble. The others still get theirs.
        check(signal);
        if (!isKodaError(error)) throw error;
        failed ??= error;
      }
    }
    if (failed) throw failed;
  }
  return { push, reconnect };
}
