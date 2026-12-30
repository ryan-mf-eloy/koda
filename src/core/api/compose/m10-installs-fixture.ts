import { optIn, type Pair } from './m10-autonomy-fixture';

/** An automation that a person puts on a host with a Core, by the commands of the screens. */

export const HOURLY = { kind: 'schedule', cron: '0 * * * *', tz: 'UTC' } as const;
type Create = Parameters<Pair['t']['client']['automations']['create']>[0];

/** On this computer, and it fires here. */
export async function automation(h: Pair, more: Partial<Create> = {}): Promise<string> {
  const { value } = await h.t.client.automations.create({
    ...{ name: 'Watch', agentId: h.agentId as `agt_${string}`, prompt: 'Look around' },
    ...{ trigger: HOURLY, destination: { kind: 'none', label: '' } },
    ...more,
  });
  return value.id;
}

export const installRow = (h: Pair, automationId: string) =>
  h.t.db
    .prepare('select * from host_installs where automation_id = ? order by rowid desc limit 1')
    .get(automationId) as Record<string, string | number | null> | undefined;

/** The host may do it alone, and it has it. */
export async function installed(h: Pair, more: Partial<Create> = {}): Promise<string> {
  await optIn(h);
  const id = await automation(h, more);
  await h.t.client.automations.installOnHost({ id: id as never, hostId: h.p.id as never });
  await h.until(() => installRow(h, id)).toMatchObject({ state: 'installed', last_error: null });
  return id;
}

/** The runs of an automation as this desktop has them, the oldest first. */
export const runsHere = (h: Pair, automationId: string) =>
  h.t.db
    .prepare(
      `select a.occurrence_key, a.status, a.origin, a.host_id, a.run_id, a.dup_of_run_id,
         r.status as run, r.conversation_id, h.kind
         from automation_runs a left join runs r on r.id = a.run_id
         left join host_runs h on h.run_id = a.run_id
        where a.automation_id = ? order by a.created_at, a.rowid`,
    )
    .all(automationId) as Record<string, string | null>[];
