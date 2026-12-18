import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { idSchema } from '@koda/contracts/schemas/ids';
import type { ProjectsDeps } from './ports';
import type { Catalog } from './catalog';
import type { ProjectService } from '../ports';
import { publishEvent } from '../../db';
import { KodaError } from '../../kernel';
import { listed } from './discovery';
import { script, transition } from './scripts';
import { commands } from './shared';
import { eligible, merged } from './retention';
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
      function checkCleanup(actual: typeof found) {
        if (!automatic) return;
        const target = eligible(d, c.tree(id));
        if (!target?.due || actual?.branch !== t.branch || actual.head !== target.head)
          throw new KodaError('worktree.dirty');
      }
      checkCleanup(found);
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
      const removeBranch = deleteBranch ?? (!!found.head && found.head === merged(d, t)?.head);
      transition(d, c, id, 'archiving');
      try {
        if (c.trusted(r)) await script(d, c, w, 'archive', signal);
        if (c.busy(id)) throw new KodaError('worktree.sessions_running');
        if (automatic) {
          const current = (await listed(d, main.root, signal)).find((a) => a.path === w.root);
          c.resolve(id, true);
          checkCleanup(current);
        }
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
