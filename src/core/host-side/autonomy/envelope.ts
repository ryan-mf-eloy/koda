import type { Db } from '../../db';
import type { GivenPeriod } from '../../guardrails';
import { createAutonomyState } from './state';

/**
 * What this host may spend while its desktop is away (L24b §5.33.7): an amount for the day of an
 * agent and one for the month of the workspace. Only the runs that this host starts by itself
 * count, because the desktop gave every other run its own amounts.
 */

const SPENT = `select coalesce(sum(u.billed_micro), 0) as billedMicro,
    coalesce(sum(u.equivalent_micro), 0) as equivalentMicro
  from usage_events u join link_runs l on l.run_id = u.root_run_id
  where l.kind = 'autonomous' and u.at >= @since and (@agentId is null or u.agent_id = @agentId)`;

export function createEnvelope(
  db: Db,
  /** When the day and the month began, in the time zone of the settings here. */
  since: { day(): number; month(): number },
) {
  const state = createAutonomyState(db);
  const own = db.conn.prepare("select 1 from link_runs where run_id = ? and kind = 'autonomous'");
  const spent = db.conn.prepare<
    [{ since: number; agentId: string | null }],
    { billedMicro: number; equivalentMicro: number }
  >(SPENT);
  const held = db.conn
    .prepare(
      `select distinct r.root_run_id from runs r join link_runs l on l.run_id = r.root_run_id
        where l.kind = 'autonomous' and r.status = 'held' and r.hold_reason = 'budget'`,
    )
    .pluck();

  return {
    /** Undefined for a run that the desktop started. */
    of(rootRunId: string, agentId: string | undefined): GivenPeriod[] | undefined {
      if (!own.get(rootRunId)) return undefined;
      const envelope = state.get('envelope');
      // Nobody can say what it may cost. Then it may cost nothing.
      if (!envelope) return [{ scope: 'workspace-month', limitMicroUsd: 0, spent: NOTHING }];
      const { agentDay, workspaceMonth } = envelope;
      const day = agentId === undefined ? undefined : agentDay[agentId];
      const total = (from: number, agent: string | null) =>
        spent.get({ since: from, agentId: agent }) ?? NOTHING;
      const periods: GivenPeriod[] = [];
      if (day !== undefined && agentId !== undefined)
        periods.push({
          ...{ scope: 'agent-day', limitMicroUsd: day },
          spent: total(since.day(), agentId),
        });
      // Without a budget of the month nothing limits it (§5.33.7).
      if (workspaceMonth > 0)
        periods.push({
          ...{ scope: 'workspace-month', limitMicroUsd: workspaceMonth },
          spent: total(since.month(), null),
        });
      return periods;
    },
    /** The roots of the runs that wait for more of it. */
    held: () => held.all() as string[],
  };
}
export type Envelope = ReturnType<typeof createEnvelope>;

const NOTHING = { billedMicro: 0, equivalentMicro: 0 };
