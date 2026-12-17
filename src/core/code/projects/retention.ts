import { hash } from './shared';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import type { Tree } from './catalog';
import type { ProjectsDeps } from './ports';

export const day = 86_400_000;
type Merge = { key: string; at: number; head: string | null };

export function setRetention(tx: WriteTx, tree: Tree, repoId: string, keep: boolean, now: number) {
  if (tree.repo_id !== repoId) throw new KodaError('code.worktree_not_found');
  if (tree.is_primary) throw new KodaError('worktree.primary');
  if (!!tree.keep_after_merge === keep) return;
  tx.conn
    .prepare(
      'update worktrees set keep_after_merge=?,cleanup_resumed_at=?,updated_at=? where id=? and repo_id=?',
    )
    .run(Number(keep), keep ? null : now, now, tree.id, repoId);
}

export function merged(d: ProjectsDeps, t: Tree) {
  if (t.origin_pull_head === 'fork' || t.branch === 'HEAD') return;
  const scope = d.forge.cacheScope(t.repo_id, t.id);
  if (!scope) return;
  return d.db.conn
    .prepare(
      `select key,sort_at as at,json_extract(payload_json,'$.headSha') as head
       from forge_objects where kind='pull' and repo_id=? and state='merged' and instr(key,? || ':')=1
       and json_extract(payload_json,'$.sourceBranch')=? and sort_at>=?
       order by sort_at desc,key desc limit 1`,
    )
    .get(t.repo_id, scope, t.branch, t.created_at) as Merge | undefined;
}

export function eligible(d: ProjectsDeps, t: Tree) {
  const value = d.settings.get('git.autoCleanupWorktrees');
  if (t.keep_after_merge || (value !== '1d' && value !== '7d' && value !== '30d')) return;
  const last = merged(d, t);
  const now = d.clock.now();
  if (!last?.head || last.at > now - Number.parseInt(value, 10) * day) return;
  // A keep decision and its cancellation can share a millisecond with an earlier notice.
  const since = Math.max(last.at, (t.cleanup_resumed_at ?? -1) + 1);
  if (now < since) return;
  const targetDigest = hash([last.key, last.head, last.at]);
  const notice = d.db.conn
    .prepare(
      `select max(at) from events where name='worktree.cleanup_scheduled'
       and json_extract(payload,'$.worktreeId')=? and json_extract(payload,'$.repoId')=? and json_extract(payload,'$.targetDigest')=? and at>=?`,
    )
    .pluck()
    .get(t.id, t.repo_id, targetDigest, since) as number | null;
  return { head: last.head, targetDigest, notice, due: notice !== null && notice <= now - day };
}
