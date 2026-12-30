import type { Db } from '../../db';

/** An automation in the tables of a host, as a template puts it there (package E1). */
export function createAutomationRow(
  conn: Db['conn'],
  row: { id: string; agentId: string; now: number; cron: string },
): void {
  conn
    .prepare(
      `insert into automations (id, owner_kind, agent_id, name, prompt, trigger_kind, cron, tz,
         overlap, last_scheduled_at, enabled, created_at, updated_at)
       values (@id, 'workspace', @agentId, 'Watch', 'Look around', 'schedule', @cron, 'UTC', 'skip',
         @now, 1, @now, @now)`,
    )
    .run(row);
}
