import { KodaError } from '../../kernel';
import type { AutomationRow } from '../automations';
import type { HostFacts, HostWorkDeps } from './ports';

/** Which automations a host can fire (L18 §5.13.1), asked in the order of that table. */

export type Refusal =
  | 'desktop_events'
  | 'runtime_unavailable'
  | 'provider_unreachable'
  | 'integration_not_allowed_on_host'
  | 'precheck_path'
  | 'not_confirmed'
  /** It is on another host, or a removal has to reach one first (L24b §4.8). */
  | 'installed_elsewhere'
  | 'removal_owed';

export const notInstallable = (reason: Refusal): KodaError =>
  new KodaError('automation.not_installable', { params: { reason } });

export async function assertInstallable(
  deps: Pick<HostWorkDeps, 'seam' | 'agents' | 'accountOnHosts' | 'intake'>,
  row: AutomationRow,
  host: HostFacts,
): Promise<void> {
  const { seam } = deps;
  if (row.trigger_kind === 'event' && row.event_source === 'koda')
    throw notInstallable('desktop_events');
  const agentId = row.agent_id;
  if (agentId === null || !seam.hasRuntime(host.id, agentId))
    throw notInstallable('runtime_unavailable');
  if (!seam.reachesModel(host.id, { agentId, modelId: row.model_id }))
    throw notInstallable('provider_unreachable');
  const watched = row.trigger_kind === 'event' ? deps.intake.watchedBy(row.id) : [];
  if (
    watched.some(
      ({ source, accountId }) => !deps.accountOnHosts({ source, accountId, hostId: host.id }),
    ) ||
    deps.agents.keptAccounts(agentId, host.id).length > 0
  )
    throw notInstallable('integration_not_allowed_on_host');
  if (row.precheck_cwd !== null && !(await seam.hasPath(host.id, row.precheck_cwd)))
    throw notInstallable('precheck_path');
  assertConfirmed(row);
}

export function assertConfirmed(row: AutomationRow): void {
  if (row.enabled === 0) throw notInstallable('not_confirmed');
}
