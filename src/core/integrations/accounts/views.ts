import * as z from 'zod';
import {
  IntegrationAccountViewSchema,
  IntegrationHostGrantSchema,
  type IntegrationAccountView,
  ConnectMethodTypeSchema,
} from '@koda/contracts/entities/integrations';
import type { Db } from '../../db';
import { toIso, KodaError } from '../../kernel';
import { integrationViews } from '../catalogue';
import type { IntegrationAccountDeps } from './ports';
const optional = z.string().nullable();
const timestamp = z.number().nullable();
const schema = z.object({
  id: IntegrationAccountViewSchema.shape.id,
  integration_id: z.string(),
  external_id: z.string(),
  name: z.string(),
  handle: z.string(),
  avatar_blob_id: optional,
  base_url: optional,
  region: optional,
  auth_method: ConnectMethodTypeSchema,
  grant_id: optional,
  client_id: optional,
  secret_ref: optional,
  status: IntegrationAccountViewSchema.shape.status,
  status_reason: optional,
  expires_at: timestamp,
  allow_on_hosts: z.number(),
  api_secret_ref: optional,
  api_scopes: z.string(),
  is_default: z.number(),
  connected_at: z.number(),
  checked_at: timestamp,
  last_used_at: timestamp,
});
export type Account = z.infer<typeof schema>;
export const missing = () => new KodaError('integrations.account_not_found');
export function load(db: Db, accountId: string, id?: string) {
  const row = schema.safeParse(
    db.conn.prepare('SELECT * FROM integration_accounts WHERE id=?').get(accountId),
  ).data;
  if (!row || (id && row.integration_id !== id)) throw missing();
  return row;
}
const link = z.object({ account_id: z.string(), agent_id: z.string() });
const host = IntegrationHostGrantSchema.extend({ accountId: z.string() });
function grouped<T>(values: T[], key: (row: T) => string) {
  const map = new Map<string, T[]>();
  for (const value of values) {
    const k = key(value);
    const group = map.get(k) ?? [];
    group.push(value);
    map.set(k, group);
  }
  return map;
}
function project(row: Account, links: z.infer<typeof link>[], hosts: z.infer<typeof host>[]) {
  return IntegrationAccountViewSchema.parse({
    id: row.id,
    name: row.name,
    handle: row.handle,
    avatarBlobId: row.avatar_blob_id ?? undefined,
    status: row.status,
    statusReason: row.status_reason ? { key: 'integrations.' + row.status_reason } : undefined,
    connectedAt: toIso(row.connected_at),
    agentIds: links.map((l) => l.agent_id),
    isDefault: !!row.is_default,
    method: row.auth_method,
    expiresAt: row.expires_at === null ? undefined : toIso(row.expires_at),
    checkedAt: row.checked_at === null ? undefined : toIso(row.checked_at),
    allowOnHosts: !!row.allow_on_hosts,
    apiCredentialSet: !!row.api_secret_ref,
    apiScopes: row.api_scopes.split(' ').filter(Boolean),
    grantsOnHosts: hosts.map(({ accountId: _, ...grant }) => grant),
    site: row.base_url ?? undefined,
    region: row.region ?? undefined,
  });
}
export function projections(d: IntegrationAccountDeps) {
  const conn = d.db.conn;
  function list() {
    const rows = schema
      .array()
      .parse(
        conn
          .prepare('SELECT * FROM integration_accounts ORDER BY is_default DESC,connected_at,id')
          .all(),
      );
    const links = grouped(
      link
        .array()
        .parse(conn.prepare('SELECT * FROM integration_account_agents ORDER BY agent_id').all()),
      (l) => l.account_id,
    );
    const hosts = grouped(
      host
        .array()
        .parse(
          conn
            .prepare(
              'SELECT id,account_id AS accountId,host_id AS hostId,kind,status,revocation FROM integration_host_grants WHERE account_id IS NOT NULL',
            )
            .all(),
        ),
      (h) => h.accountId,
    );
    const accounts = new Map<string, IntegrationAccountView[]>();
    for (const [id, group] of grouped(rows, (r) => r.integration_id)) {
      accounts.set(
        id,
        group.map((r) => project(r, links.get(r.id) ?? [], hosts.get(r.id) ?? [])),
      );
    }
    return integrationViews(d.catalogue, accounts, 'm5', (id, scope) =>
      d.policy.scopeEnabled(id, scope),
    );
  }
  function view(id: string) {
    const found = list().find((v) => v.id === id);
    if (!found) throw new KodaError('integrations.not_found');
    return found;
  }
  function account(id: string, accountId: string) {
    const found = view(id).accounts.find((a) => a.id === accountId);
    if (!found) throw missing();
    return found;
  }
  return { view, account, list };
}
