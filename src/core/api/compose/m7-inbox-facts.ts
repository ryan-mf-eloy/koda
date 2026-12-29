import type { Db } from '../../db';
import type { WorkFacts } from '../../inbox';

const LINE_MAX = 280;
/** Vendor names, the same in every language. */
const VENDORS: Record<string, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  linear: 'Linear',
  jira: 'Jira',
};

function firstLine(text: string): string | undefined {
  const line = text
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part !== '');
  // A character cut in two is dropped.
  return line?.slice(0, LINE_MAX).replace(/[\uD800-\uDBFF]$/, '');
}

/** The one place that reads the names the items carry (L25 §5.2). */
export function workFactsOf(db: Db): WorkFacts {
  const { conn } = db;
  const text = (sql: string) => {
    const statement = conn.prepare(sql).pluck();
    return (id: string) => (statement.get(id) as string | null | undefined) ?? undefined;
  };
  const task = conn.prepare('select key_n, source from tasks where id = ?');
  // A rule for every agent came from the approval of one.
  const rule = conn.prepare(
    `select coalesce(r.agent_id, a.agent_id) as agentId from guardrail_rules r
       left join approvals a on a.id = r.approval_id
      where r.id = ? and r.status = 'pending_confirmation'`,
  );
  const words = text(
    `select text from messages where run_id = ? and author_kind = 'agent' and status = 'complete'
        and branch = 'current' and text <> '' order by ord desc limit 1`,
  );
  const host = conn.prepare<
    [string],
    { name: string; archived_at: number | null; cleanup_pending: number }
  >('select name, archived_at, cleanup_pending from hosts where id = ?');
  return {
    host(id) {
      const row = host.get(id);
      return (
        row && {
          name: row.name,
          archived: row.archived_at !== null,
          cleanupPending: row.cleanup_pending === 1,
        }
      );
    },
    task(id) {
      const row = task.get(id) as { key_n: number; source: string } | undefined;
      return row && { key: `KODA-${row.key_n.toString()}`, source: VENDORS[row.source] ?? null };
    },
    taskSourceScope: text('select scope_name from task_source_links where id = ?'),
    conversationTitle: text('select title from conversations where id = ?'),
    automationAgent: text('select agent_id from automations where id = ?'),
    accountIntegration: text('select integration_id from integration_accounts where id = ?'),
    subscriptionResource: text('select resource from event_subscriptions where id = ?'),
    pendingRule: (id) => rule.get(id) as { agentId: string | null } | undefined,
    lastWords(runId) {
      const said = words(runId);
      return said === undefined ? undefined : firstLine(said);
    },
  };
}
