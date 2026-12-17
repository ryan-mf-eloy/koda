import * as z from 'zod';
import type { WriteTx } from '../../db';
import type { AuthOwner, McpAuthTarget } from '../ports';
import type { WipeOutcome } from '../../storage';
import { required } from './flow';
import { custody, match, type Binding } from './custody';
import { formRequest, readTokens } from './protocol';
import type { McpAuthorizationDeps } from './ports';
import type { Client, clients } from './clients';

export function grants(deps: McpAuthorizationDeps, registry: ReturnType<typeof clients>) {
  const { db, clock, net } = deps;
  const store = custody(deps);
  // Vendors can reissue the same token. Header values alone cannot identify a generation.
  const issued = new WeakMap<Headers, string>();
  const active = new Map<string, Promise<void>>();
  const retiring = new Map<string, Client>();
  const stopping = new AbortController();
  const retry = new Set<string>();
  db.write((tx) => {
    for (const id of tx.conn
      .prepare("SELECT id FROM mcp_oauth_grants WHERE status='refreshing'")
      .pluck()
      .all())
      retry.add(z.string().parse(id));
    tx.conn.prepare("UPDATE mcp_oauth_grants SET status='valid' WHERE status='refreshing'").run();
    for (const id of tx.conn
      .prepare(
        "SELECT DISTINCT owner_id FROM secrets WHERE owner_kind='mcp' AND owner_id GLOB 'ogr_*' AND owner_id NOT IN(SELECT id FROM mcp_oauth_grants)",
      )
      .pluck()
      .all())
      store.erase(tx, z.string().parse(id));
  });
  function request(b: Binding, url: string, params: Record<string, string>, signal: AbortSignal) {
    const secret = b.secret ? store.resolve(b.secret, url) : undefined;
    const req = formRequest(url, { client_id: b.clientId, ...params }, secret, b.post);
    return net.send(new Request(req, { signal }), b.policy);
  }
  function status(b: Binding, state: 'refreshing' | 'expired' | 'revoked') {
    return db.write((tx) => {
      const result = tx.conn
        .prepare(
          "UPDATE mcp_oauth_grants SET status=?,updated_at=? WHERE id=? AND status!='revoked'",
        )
        .run(state, clock.now(), b.id);
      if (result.changes && state === 'expired' && 'accountId' in b.owner)
        deps.expireAccount?.(tx, b.owner.accountId, b.id);
      if (result.changes)
        store.changed(tx, b.owner, state === 'expired' ? 'mcp.auth_required' : undefined);
      return !!result.changes;
    });
  }
  async function rotate(b: Binding) {
    if (!status(b, 'refreshing')) throw required();
    try {
      if (!b.refresh) throw required();
      const refresh_token = store.resolve(b.refresh, b.token);
      const response = await request(
        b,
        b.token,
        { grant_type: 'refresh_token', resource: b.resource, refresh_token },
        stopping.signal,
      );
      const tokens = await readTokens(response, b.resource, b.issuer);
      const next = await store.stage(b, {
        ...tokens,
        refresh_token: tokens.refresh_token ?? refresh_token,
      });
      try {
        stopping.signal.throwIfAborted();
        store.publish(next, b.id, () => {}, true);
        retry.delete(b.id);
      } catch (error) {
        if (retiring.has(b.id)) await revokeSuccessor(next);
        db.write((tx) => store.erase(tx, next.id));
        throw error;
      }
    } catch {
      if (!stopping.signal.aborted) status(b, 'expired');
      throw required();
    }
  }
  function refreshOnce(b: Binding) {
    const current = active.get(b.id);
    if (current) return current;
    const job = rotate(b).finally(async () => {
      const held = retiring.get(b.id);
      try {
        if (held) await registry.release(held);
      } finally {
        retiring.delete(b.id);
        active.delete(b.id);
      }
    });
    active.set(b.id, job);
    return job;
  }
  function needsRefresh(b: Binding, resource: string, rejected?: Headers) {
    const failed =
      rejected &&
      issued.get(rejected) === b.id &&
      rejected.get('authorization') === store.headers(b, resource).get('authorization');
    const due = b.expiresAt !== null && b.expiresAt - clock.now() <= 300000;
    return active.has(b.id) || failed || retry.has(b.id) || (due && !rejected);
  }
  async function get(target: McpAuthTarget, rejected?: Headers, signal?: AbortSignal) {
    signal?.throwIfAborted();
    stopping.signal.throwIfAborted();
    const { owner, resource } = target;
    const row = store.find(owner);
    if (!row || row.status === 'expired' || row.status === 'revoked') throw required();
    const b = store.load(owner);
    match(b, resource);
    if (needsRefresh(b, resource, rejected)) await refreshOnce(b);
    signal?.throwIfAborted();
    stopping.signal.throwIfAborted();
    if (store.find(owner)?.status !== 'valid') throw required();
    const current = store.load(owner);
    const headers = store.headers(current, resource);
    issued.set(headers, current.id);
    return headers;
  }
  function checkChallenge({ owner, resource }: McpAuthTarget, sent: Headers, code: 401 | 403) {
    const row = store.find(owner);
    if (row?.status !== 'valid' || issued.get(sent) !== row.id) return false;
    const binding = store.load(owner);
    match(binding, resource);
    return code === 403 || status(binding, 'expired');
  }
  async function revokeTokens(b: Binding, signal: AbortSignal) {
    let ok = true;
    if (b.revoke) {
      for (const ref of [b.refresh, b.access]) {
        if (!ref) continue;
        try {
          const response = await request(
            b,
            b.revoke,
            {
              token: store.resolve(ref, b.revoke),
              token_type_hint: ref === b.refresh ? 'refresh_token' : 'access_token',
            },
            signal,
          );
          await response.body?.cancel();
          if (!response.ok) ok = false;
        } catch {
          ok = false;
        }
      }
    }
    return ok;
  }
  async function revokeSuccessor(next: Binding) {
    const ctl = new AbortController();
    const cancel = clock.setTimer(5000, () => ctl.abort());
    try {
      if (!(await revokeTokens(next, ctl.signal))) deps.logger.warn('mcp.oauth.revoke_failed');
    } finally {
      cancel();
    }
  }
  function unlink(tx: WriteTx, owner: AuthOwner, row: { id: string }) {
    if ('accountId' in owner)
      tx.conn
        .prepare(
          'UPDATE integration_accounts SET grant_id=NULL,client_id=NULL WHERE id=? AND grant_id=?',
        )
        .run(owner.accountId, row.id);
    tx.conn.prepare('DELETE FROM mcp_oauth_grants WHERE id=?').run(row.id);
    store.erase(tx, row.id);
    store.changed(tx, owner);

    tx.afterCommit(() => {
      retry.delete(row.id);
    });
  }
  function detach(tx: WriteTx, accountId: string) {
    const owner = { accountId };
    const row = store.find(owner);
    if (!row) return;
    unlink(tx, owner, row);
    // A duplicate may share a vendor token family with its replacement.
    registry.forget(tx, row.client_id);
  }
  async function revokeOnly(owner: AuthOwner, signal: AbortSignal) {
    try {
      signal.throwIfAborted();
      const row = store.find(owner);
      if (!row) return false;
      const pending = active.get(row.id);
      if (pending) await pending;
      signal.throwIfAborted();
      const b = store.load(owner);
      if (!b.revoke) return false;
      return await revokeTokens(b, signal);
    } catch {
      return false;
    }
  }
  async function remove(owner: AuthOwner) {
    const row = store.find(owner);
    if (!row) return true;
    const ctl = new AbortController();
    const cancel = clock.setTimer(5000, () => ctl.abort());
    let ok: boolean;
    try {
      db.write((tx) =>
        tx.conn.prepare("UPDATE mcp_oauth_grants SET status='revoked' WHERE id=?").run(row.id),
      );
      // A late refresh may still need this client's secret and registration for revocation.
      if (active.has(row.id) && !retiring.has(row.id))
        retiring.set(row.id, registry.retain(row.client_id));
      try {
        ok = await revokeTokens(store.load(owner), ctl.signal);
      } catch {
        ok = false;
      }
      db.write((tx) => unlink(tx, owner, row));
      ok = (await registry.cleanup(row.client_id, ctl.signal)) && ok;
      if (!ok) deps.logger.warn('mcp.oauth.revoke_failed');
      return ok;
    } finally {
      cancel();
    }
  }
  async function all(revoke: (owner: AuthOwner) => Promise<boolean>): Promise<WipeOutcome> {
    const rows = db.conn
      .prepare('SELECT id,server_id FROM mcp_oauth_grants WHERE server_id IS NOT NULL')
      .all();
    const results = [];
    for (const value of rows) {
      const { id, server_id } = z.object({ id: z.string(), server_id: z.string() }).parse(value);
      const owner = { serverId: server_id };
      const ok = await revoke(owner).catch(() => false);
      results.push({
        step: 'mcp',
        target: id,
        ok,
        ...(ok ? {} : { errorKey: 'mcp.auth_required' }),
      });
    }
    return results;
  }
  return {
    store,
    get,
    checkChallenge,
    remove,
    detach,
    revokeOnly,
    all,
    revokeTokens,
    async close() {
      stopping.abort();
      await Promise.allSettled(active.values());
    },
  };
}
