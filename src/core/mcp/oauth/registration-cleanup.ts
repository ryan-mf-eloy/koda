import * as z from 'zod';
import { endpoint } from './discovery';
import type { Client } from './clients';
import type { McpAuthorizationDeps } from './ports';

const management = z.strictObject({
  client: z.string(),
  uri: z.string(),
  token: z.string(),
  origin: z.string(),
  issuer: z.string(),
  policy: z.strictObject({
    kind: z.literal('mcp-oauth'),
    serverOrigin: z.string().optional(),
    allowedOrigins: z.array(z.string()),
  }),
});

export function registrationCleanup(
  { db, secrets, net }: McpAuthorizationDeps,
  leases: Map<string, number>,
  find: (sql: string, ...args: string[]) => Client | undefined,
) {
  function busy(id: string) {
    return (
      leases.has(id) ||
      db.conn
        .prepare(
          'SELECT 1 FROM mcp_oauth_grants WHERE client_id=? UNION ALL SELECT 1 FROM integration_accounts WHERE client_id=?',
        )
        .get(id, id)
    );
  }
  function removeLocal(c: Client) {
    if (busy(c.id)) return false;
    return db.write((tx) => {
      const deleted = tx.conn.prepare('DELETE FROM mcp_oauth_clients WHERE id=?').run(c.id).changes;
      if (deleted) secrets.store.deleteOwned(tx, 'mcp', c.id, 'system');
      return !!deleted;
    });
  }
  function managementRequest(c: Client, signal: AbortSignal) {
    const ref = c.registration_access_token_ref;
    if (!ref) return undefined;
    const data = management.parse(JSON.parse(secrets.store.resolve(ref)));
    if (data.client !== c.client_id || data.issuer !== c.issuer || data.origin !== c.bound_origin)
      return undefined;
    const request = new Request(endpoint(data.uri), {
      method: 'DELETE',
      headers: { authorization: 'Bearer ' + data.token },
      signal,
    });
    return { request, policy: data.policy };
  }
  async function unregister(c: Client, signal: AbortSignal, ephemeral = false) {
    try {
      const operation = managementRequest(c, signal);
      if (!ephemeral && !removeLocal(c)) return false;
      if (!operation) return !c.registration_access_token_ref;
      const response = await net.send(operation.request, operation.policy);
      await response.body?.cancel();
      if (ephemeral)
        db.write((tx) => {
          tx.conn
            .prepare('UPDATE mcp_oauth_clients SET registration_access_token_ref=NULL WHERE id=?')
            .run(c.id);
          secrets.store.deleteOwned(tx, 'mcp', c.id, 'system');
        });
      return response.ok;
    } catch {
      if (!ephemeral) removeLocal(c);
      return false;
    }
  }
  async function cleanup(id: string, signal: AbortSignal) {
    const c = find('id=?', id);
    if (!c || busy(id)) return true;
    return unregister(c, signal);
  }
  async function release(c: Client, ephemeral = false) {
    const count = (leases.get(c.id) ?? 1) - 1;
    if (count) {
      leases.set(c.id, count);
      return;
    }
    leases.delete(c.id);
    const signal = new AbortController().signal;
    if (ephemeral) await unregister(c, signal, true);
    await cleanup(c.id, signal);
  }
  return { cleanup, release };
}
