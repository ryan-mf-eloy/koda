import type { Db } from '../../db';

/**
 * What the hosts that run on their own may still spend (L24b §5.33.7). They count alone, so until
 * the day or the month is over this desktop counts the rest of their share as gone. A host that was
 * told to stop and did not hear it yet still has its share.
 */

const HOSTS = `select h.id, h.autonomy_envelope_pct as pct from hosts h
    left join host_sync s on s.host_id = h.id
  where h.kind <> 'local' and h.abandoned_at is null
    and (h.autonomy = 'on' or s.autonomy_sent is not null)
    and exists (select 1 from host_installs i left join automations a on a.id = i.automation_id
      where i.host_id = h.id and i.removed_at is null and (@agentId is null or a.agent_id = @agentId
        or exists (select 1 from json_each(i.facts_json, '$.agentIds') f where f.value = @agentId)))`;
const SPENT = `select coalesce(sum(u.billed_micro), 0) as spent
  from usage_events u join host_runs h on h.run_id = u.root_run_id
  where h.host_id = @hostId and h.kind = 'autonomous' and u.at >= @since
    and (@agentId is null or u.agent_id = @agentId)`;

/** The share of one budget. An amount that exists is never sent as "no limit". */
export const shareOf = (microUsd: number, pct: number) =>
  Math.max(1, Math.floor((microUsd * pct) / 100));

export function createEnvelopeSpend(db: Pick<Db, 'conn'>) {
  const hosts = db.conn.prepare<[{ agentId: string | null }], { id: string; pct: number }>(HOSTS);
  const spent = db.conn
    .prepare<[{ hostId: string; since: number; agentId: string | null }], number>(SPENT)
    .pluck();
  return (budget: { agentId?: string; limitMicroUsd: number; since: number }): number => {
    const agentId = budget.agentId ?? null;
    let sum = 0;
    for (const { id: hostId, pct } of hosts.all({ agentId })) {
      const used = spent.get({ hostId, since: budget.since, agentId }) as number;
      sum += Math.max(0, shareOf(budget.limitMicroUsd, pct) - used);
    }
    return sum;
  };
}
