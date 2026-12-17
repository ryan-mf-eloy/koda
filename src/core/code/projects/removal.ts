import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { idSchema } from '@koda/contracts/schemas/ids';
import type { ProjectsDeps } from './ports';
import type { Catalog, Tree } from './catalog';
import type { ProjectService } from '../ports';
import { publishEvent } from '../../db';
import { KodaError } from '../../kernel';
import { listed } from './discovery';
import { script, transition } from './scripts';
import { commands } from './shared';
export function merged(d: ProjectsDeps, t: Tree) {
  return d.db.conn
    .prepare(
      "select sort_at from forge_objects where kind='pull' and repo_id=? and state='merged' and json_extract(payload_json,'$.sourceBranch')=? and sort_at>=? order by sort_at desc limit 1",
    )
    .pluck()
    .get(t.repo_id, t.branch, t.created_at) as number | undefined;
}
export function eligible(d: ProjectsDeps, t: Tree) {
  const interval = Number.parseInt(String(d.settings.get('git.autoCleanupWorktrees')), 10);
  if (![1, 7, 30].includes(interval) || t.origin_pull_head === 'fork') return;
  const at = merged(d, t);
  return at && at <= d.clock.now() - interval * 86400000 ? at : undefined;
}
async function clearCache(d: ProjectsDeps, id: string) {
  const cache = join(d.runTempRoot, 'cache', idSchema('wtr').parse(id));
  if ((await d.workspace.realpath(cache)) !== cache) throw new KodaError('code.path_denied');
  if (d.workspace.target.kind === 'local') await rm(cache, { recursive: true, force: true });
  else if (await d.workspace.lstat(cache)) await d.workspace.trash(cache);
}
export function removal(
  d: ProjectsDeps,
  c: Catalog,
  forget: (id: string) => void,
): ProjectService['removeWorktree'] {
  return (
    { worktreeId: id, force, deleteBranch },
    { principal, clientId, signal = new AbortController().signal },
  ) => {
    const repoId = c.tree(id).repo_id;
    const automatic = principal === 'system' && clientId === 'cleanup';
    return c.projects.run(repoId, async () => {
      const t = c.tree(id);
      if (t.is_primary) throw new KodaError('worktree.primary');
      if (c.busy(id)) throw new KodaError('worktree.sessions_running');
      const r = c.row(repoId);
      async function finish() {
        await clearCache(d, id);
        return d.db.write((tx) => {
          tx.conn.prepare('delete from review_notes where scope=?').run(id);
          tx.conn.prepare('delete from worktrees where id=?').run(id);
          publishEvent(d, tx, 'worktree.removed', principal, { repoId, worktreeId: t.id });
          tx.afterCommit(() => forget(id));
          return { value: { ok: true as const }, changeSeq: c.feed(tx, repoId, id, true) };
        });
      }
      if ((t.state === 'missing' || t.state === 'failed') && !(await d.workspace.lstat(t.path)))
        return finish();
      const main = c.primary(repoId),
        w = c.resolve(id);
      const found = (await listed(d, main.root, signal)).find((a) => a.path === w.root);
      if (!found || found.path === main.root) throw new KodaError('code.path_denied');
      function checkCleanup() {
        if (automatic && (found?.branch !== t.branch || !eligible(d, c.tree(id))))
          throw new KodaError('worktree.dirty');
      }
      checkCleanup();
      if (
        !force &&
        (
          await commands(
            d,
            w.root,
            signal,
          )(['status', '--porcelain=v2', '-z', '--untracked-files=all'])
        ).data
      )
        throw new KodaError('worktree.dirty');
      if (c.busy(id)) throw new KodaError('worktree.sessions_running');
      const removeBranch = deleteBranch ?? !!merged(d, t);
      transition(d, c, id, 'archiving');
      try {
        if (c.trusted(r)) await script(d, c, w, 'archive', signal);
        if (c.busy(id)) throw new KodaError('worktree.sessions_running');
        checkCleanup();
        transition(d, c, id, 'removing');
        const run = commands(d, main.root, signal);
        await run([
          'worktree',
          'remove',
          ...(force ? ['--force'] : []),
          '--end-of-options',
          w.root,
        ]);
      } catch (e) {
        transition(d, c, id, 'ready');
        throw e;
      }
      const result = await finish();
      if (
        removeBranch &&
        found.branch === t.branch &&
        found.branch !== 'HEAD' &&
        found.branch !== r.default_branch
      ) {
        d.git.validate(found.branch, 'branch');
        await commands(d, main.root, signal)(['branch', '-d', '--', found.branch]);
      }
      return result;
    });
  };
}
