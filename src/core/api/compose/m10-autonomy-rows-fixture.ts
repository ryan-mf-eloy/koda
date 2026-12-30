import type { Db } from '../../db';

/** An automation in the tables of a host, as a template puts it there (package E1). */
export function createAutomationRow(
  conn: Db['conn'],
  row: {
    id: string;
    agentId: string;
    now: number;
    cron: string;
    enabled?: 0 | 1;
    accountId?: string;
  },
): void {
  conn
    .prepare(
      `insert into automations (id, owner_kind, agent_id, name, prompt, trigger_kind, cron, tz,
         overlap, last_scheduled_at, event_account_id, enabled, created_at, updated_at)
       values (@id, 'workspace', @agentId, 'Watch', 'Look around', 'schedule', @cron, 'UTC', 'skip',
         @now, @accountId, @enabled, @now, @now)`,
    )
    .run({ enabled: 1, accountId: null, ...row });
}

/** What the desktop has of an install: its record, and here a stopped automation, so only one fires. */
export function createInstallRow(
  conn: Db['conn'],
  row: { installId: string; automationId: string; hostId: string; now: number },
): void {
  conn
    .prepare(
      `insert into host_installs (install_id, automation_id, host_id, state, generation_acked,
         rev_wanted, rev_installed, install_sent_at, resume_after, updated_at)
       values (@installId, @automationId, @hostId, 'installed', 1, 1, 1, @now, @now, @now)`,
    )
    .run(row);
}
