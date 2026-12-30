import * as z from 'zod';
import { AutomationIdSchema } from '@koda/contracts/entities/automation-runs';
import type { Db } from '../../db';
import type { HostInstalls, Install } from './ports';

/** What the card reads of `host_installs`, and what happens to all rows of a host at once. */

const Row = z.object({
  installId: z.string(),
  automationId: AutomationIdSchema,
  name: z.string(),
  state: z.enum(['installing', 'installed', 'uninstall_owed', 'desktop']),
  desired: z.enum(['installed', 'paused', 'removed']),
  desiredReason: z.string().nullable(),
  revWanted: z.int(),
  revInstalled: z.int().nullable(),
  observed: z
    .string()
    .nullable()
    .transform((text): unknown => (text === null ? null : JSON.parse(text))),
  uninstallOwed: z.literal([0, 1]).transform(Boolean),
});

export function readInstalls(db: Db) {
  const of = db.conn.prepare(
    `select i.install_id as installId, i.automation_id as automationId, a.name, i.state,
       i.desired, i.desired_reason as desiredReason, i.rev_wanted as revWanted,
       i.rev_installed as revInstalled, i.observed_json as observed,
       i.uninstall_owed as uninstallOwed
       from host_installs i join automations a on a.id = i.automation_id
      where i.host_id = ? and i.removed_at is null order by a.name, i.install_id`,
  );
  const agents = db.conn
    .prepare(
      `select distinct a.agent_id from host_installs i join automations a on a.id = i.automation_id
        where i.host_id = ? and i.removed_at is null and a.agent_id is not null order by 1`,
    )
    .pluck();
  return {
    of: (hostId: string): Install[] => z.array(Row).parse(of.all(hostId)),
    agents: (hostId: string) => agents.all(hostId) as string[],
  };
}
export type Installs = ReturnType<typeof readInstalls>;

/** Until the owner of the installs takes over. Nothing was sent, so nothing is owed. */
export const plainInstalls = (clock: { now(): number }): HostInstalls => ({
  removeAll(tx, hostId) {
    tx.conn
      .prepare(
        `update host_installs set desired = 'removed', desired_reason = 'autonomy_off',
           uninstall_owed = install_sent_at is not null,
           removed_at = case when install_sent_at is null then @now end,
           state = case when install_sent_at is null then 'desktop' else 'uninstall_owed' end,
           updated_at = @now
          where host_id = @hostId and desired <> 'removed'`,
      )
      .run({ hostId, now: clock.now() });
  },
  settle: (tx, hostId) =>
    void tx.conn.prepare('delete from host_installs where host_id = ?').run(hostId),
});
