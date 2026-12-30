import type { IntegrationHostLink } from '../../integrations';
import { KodaError } from '../../kernel';
import type { DesktopVaultDeps, VaultReport } from './ports';
import type { VaultRows } from './rows';

/**
 * The host as the module of integrations sees it (L16 §5.11, L24b §5.33.3). That module decides
 * which token may leave and when; here it gets the scope from what is installed, and the index
 * learns of every entry.
 */

const REPORT = {
  none: 'ready',
  ok: 'ready',
  key_file_insecure: 'key_file_insecure',
  host_key_mismatch: 'host_key_mismatch',
  orphan_deleted: 'orphan_deleted',
} as const;

/** The automations there whose agent, or whose trigger, uses this account. */
const SCOPE = `select distinct i.automation_id from host_installs i
    join automations a on a.id = i.automation_id
    join integration_accounts c on c.id = @accountId
  where i.host_id = @hostId and i.desired <> 'removed' and (
    a.event_account_id = c.id or (c.is_default = 1 and exists (
      select 1 from integration_grants g where g.agent_id = a.agent_id
        and g.integration_id = c.integration_id and g.access <> 'off')))
  order by i.automation_id`;

export function integrationLink(
  deps: DesktopVaultDeps,
  rows: VaultRows,
  problems: ReadonlyMap<string, VaultReport>,
): Omit<IntegrationHostLink, 'queueDelete'> {
  const { db, clock, cores } = deps;
  const scopeOf = db.conn.prepare(SCOPE).pluck();

  return {
    inspect(hostId, accountId) {
      if (!deps.isOn(hostId)) return undefined;
      const scope = scopeOf.all({ hostId, accountId }) as string[];
      return {
        ...{ hostId, encrypted: true, installed: scope.length > 0, scope },
        online: cores.current(hostId) !== undefined,
        vault: rows.lostGrants(hostId, accountId)
          ? 'orphan_deleted'
          : REPORT[problems.get(hostId) ?? 'ok'],
      };
    },
    async send(hostId, payload, signal) {
      const session = cores.current(hostId);
      if (!session || !deps.isOn(hostId)) throw new KodaError('host.offline');
      if (payload.method === 'hostlink.runs.credentials') {
        await session.call.hostlink.runs.credentials(payload.input as never);
        return { ok: true };
      }
      const { input } = payload;
      const { ref, scope, value } = input;
      const oauth = input.kind === 'oauth-grant' ? input.oauth : undefined;
      const grantId = oauth?.grantId ?? ref.split(':')[1];
      db.write((tx) => rows.want(tx, hostId, { ref, kind: 'integration', scope, grantId }));
      const put = {
        ...{ ref, kind: 'integration' as const, value, scope },
        ...(oauth ? { oauth: { ...oauth, client: { id: oauth.client } } } : {}),
      };
      await session.call.hostlink.vault.put(put as never);
      if (signal.aborted || cores.current(hostId) !== session) throw new KodaError('host.offline');
      db.write((tx) => rows.present(tx, hostId, { ref, scope }, clock.now()));
      return { ok: true };
    },
    rescoped(hostId, ref, scope) {
      const row = rows.get(hostId, ref);
      return row?.state === 'present' && row.scope.join() !== [...scope].sort().join();
    },
  };
}
