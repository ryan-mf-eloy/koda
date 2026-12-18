import * as z from 'zod';
import type { WorktreeView } from '@koda/contracts/entities/code';
import type { Tree } from './catalog';
import type { ProjectsDeps } from './ports';

const cachedPull = z.object({
  number: z.int().positive(),
  checks: z.array(z.object({ status: z.string() })),
});
export function activity(
  d: ProjectsDeps,
  t: Tree,
): Pick<WorktreeView, 'status' | 'sessionIds' | 'checks' | 'pullRequestNumber'> {
  const { conn } = d.db;
  const sessionIds = conn
    .prepare(
      'select sessions.id from sessions join conversations c on sessions.conversation_id=c.id where c.worktree_id=? and c.deleted_at is null order by sessions.created_at desc,sessions.id desc limit 10000',
    )
    .pluck()
    .all(t.id) as WorktreeView['sessionIds'];
  const run = conn
    .prepare(
      `select runs.status,runs.ended_at from runs join conversations c on runs.conversation_id=c.id where c.worktree_id=? and c.deleted_at is null order by case when runs.status in ('waiting_input','waiting_approval') then 0 when runs.status in ('running','queued') then 1 else 2 end, runs.updated_at desc,runs.id desc limit 1`,
    )
    .get(t.id) as { status: string; ended_at: number | null } | undefined;
  let status: WorktreeView['status'] = 'idle';
  if (run) {
    if (run.status.startsWith('waiting_')) status = 'needs-you';
    else if (['running', 'queued'].includes(run.status)) status = 'working';
    else if (run.status === 'failed') status = 'failed';
    else if (run.status === 'completed' && run.ended_at && run.ended_at > d.clock.now() - 86400000)
      status = 'done';
  }
  const json = conn
    .prepare(
      "select payload_json from forge_objects where kind='pull' and repo_id=? and state in ('open','draft') and json_extract(payload_json,'$.sourceBranch')=? order by sort_at desc limit 1",
    )
    .pluck()
    .get(t.repo_id, t.branch);
  const pull = cachedPull.safeParse(typeof json === 'string' ? JSON.parse(json) : null).data;
  const checks = pull?.checks.map((c) => c.status);
  return {
    sessionIds,
    status,
    pullRequestNumber: t.origin_pull_number ?? pull?.number,
    checks: !checks?.length
      ? undefined
      : checks.includes('failure')
        ? 'failing'
        : checks.some((s) => s === 'running' || s === 'queued')
          ? 'pending'
          : 'passing',
  };
}
