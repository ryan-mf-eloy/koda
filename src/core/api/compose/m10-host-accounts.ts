import type { RunBundleV1 } from '@koda/contracts/link/run-bundle';
import type { WriteTx } from '../../db';
import type { IntegrationCataloguePort } from '../../integrations';
import { KodaError, type Clock } from '../../kernel';
import { placeIndex } from '../../mcp';
import { SNAPSHOT_MARK } from '../../secrets';
import { normaliseToolName } from '../../tools';
import type { nativeInventory } from './m5-native';

/**
 * The accounts that a run brings to a host (L16 §5.11). They are rows like those of a desktop, so
 * the connectors and Git find them where they always look. What stands for a value is a reference,
 * and the value is in memory. An account whose token stays on the desktop gets no row.
 */
export function writeAccounts(
  {
    clock,
    catalogue,
    inventory,
  }: {
    clock: Clock;
    catalogue: IntegrationCataloguePort;
    inventory: Pick<ReturnType<typeof nativeInventory>, 'index'>;
  },
  tx: WriteTx,
  { agent, tools }: RunBundleV1,
): void {
  const now = clock.now();
  const { conn } = tx;
  // The newest bundle of an agent says what the agent may use.
  conn.prepare('delete from integration_account_agents where agent_id = ?').run(agent.id);
  conn.prepare('delete from integration_grants where agent_id = ?').run(agent.id);
  const given = tools.accounts.filter(({ credentials }) => credentials.length > 0);

  for (const [at, account] of given.entries()) {
    const { integrationId, accountId, credentials, forgeHost } = account;
    const entry = catalogue.entries().find(({ id }) => id === integrationId);
    const method = entry?.auth[account.method];
    // A desktop of the same version never sends one that this host does not know.
    if (!entry || !method) throw refused();
    const fields = Object.fromEntries(credentials.map(({ field, ref }) => [field, ref]));
    const git = forgeHost !== undefined;
    // The person connected the same account again, so it has another name now.
    conn
      .prepare(
        `delete from integration_accounts where integration_id = ? and external_id = ?
           and ifnull(base_url, '') = ? and id <> ?`,
      )
      .run(integrationId, account.externalId, account.baseUrl ?? '', accountId);
    const usual = git || !given.some((one) => one !== account && first(one, account, given));
    if (usual)
      conn
        .prepare('update integration_accounts set is_default = 0 where integration_id = ?')
        .run(integrationId);
    const named = entry.scopes.filter(
      ({ id: scopeId }) => git || scopesOf(entry, tools.names).has(scopeId),
    );
    conn
      .prepare(
        `insert into integration_accounts (id, integration_id, external_id, name, handle, base_url,
           region, auth_method, secret_ref, granted_scopes, status, is_default, connected_at)
         values (@accountId, @integrationId, @externalId, @label, @label, @baseUrl, @region,
           @method, @secret, @scopes, 'connected', @usual, @at)
         on conflict (id) do update set external_id = excluded.external_id, name = excluded.name,
           handle = excluded.handle, base_url = excluded.base_url, region = excluded.region,
           auth_method = excluded.auth_method, secret_ref = excluded.secret_ref,
           granted_scopes = excluded.granted_scopes, status = 'connected', status_reason = null,
           is_default = excluded.is_default, connected_at = excluded.connected_at`,
      )
      .run({
        ...{ accountId, integrationId, externalId: account.externalId, label: account.label },
        ...{ baseUrl: account.baseUrl ?? null, region: account.region ?? null },
        ...{ method: method.type, secret: fields['token'] ?? credentials[0]?.ref },
        scopes: [...new Set(named.flatMap(({ oauthScopes }) => oauthScopes ?? []))].join(' '),
        // The order of the bundle is the one in which the desktop would choose.
        ...{ usual: Number(usual), at: at + 1 },
      });
    conn
      .prepare(
        `insert into integration_connection_details (account_id, method_index, fields_json)
         values (?, ?, ?) on conflict (account_id) do update set
           method_index = excluded.method_index, fields_json = excluded.fields_json`,
      )
      .run(accountId, account.method, JSON.stringify(fields));
    if (account.via === 'host')
      conn
        .prepare('insert into integration_account_agents (account_id, agent_id) values (?, ?)')
        .run(accountId, agent.id);
  }

  for (const { integrationId, access, requiresApproval } of tools.grants) {
    const entry = catalogue.entries().find(({ id }) => id === integrationId);
    if (!entry) throw refused();
    conn
      .prepare(
        `insert into integration_grants (integration_id, agent_id, access, ask_first,
           reply_in_place, mac, updated_at) values (?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        ...([integrationId, agent.id, access, Number(requiresApproval)] as const),
        ...([SNAPSHOT_MARK, now] as const),
      );
    // Which tools a run sees is in its bundle. A part that is off at the desktop is not in it.
    const open = conn.prepare(
      `insert into integration_scope_policy (integration_id, scope_id, enabled) values (?, ?, 1)
       on conflict (integration_id, scope_id) do update set enabled = 1`,
    );
    for (const scopeId of scopesOf(entry, tools.names)) open.run(integrationId, scopeId);
    placeIndex(
      tx,
      { id: integrationId, integration_id: integrationId },
      inventory.index(integrationId),
      now,
    );
  }
}

type Entry = ReturnType<IntegrationCataloguePort['entries']>[number];
type Account = RunBundleV1['tools']['accounts'][number];

/** Whether `one` comes before `other` as the account that is meant when none is named. */
function first(one: Account, other: Account, all: readonly Account[]): boolean {
  if (one.integrationId !== other.integrationId) return false;
  return one.forgeHost !== undefined || all.indexOf(one) < all.indexOf(other);
}

/** The parts of the integration that the tools of this run belong to. */
function scopesOf(entry: Entry, names: readonly string[]): ReadonlySet<string> {
  const mine = new Set(names);
  return new Set(
    entry.scopes
      .filter(({ tools }) => tools.some((tool) => mine.has(nameOf(entry.id, tool))))
      .map(({ id }) => id),
  );
}
const nameOf = (id: string, tool: string) => normaliseToolName(`${id}__${tool}`);
const refused = () => new KodaError('rpc.invalid_input', { params: { field: 'accounts' } });
