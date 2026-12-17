import { publishEvent } from '../../db';
import type { ProjectsDeps } from './ports';
import type { Catalog, Tree } from './catalog';
import type { ProjectService } from '../ports';
import { prune } from './checkpoints';
import { eligible } from './removal';
import { commands } from './shared';
import { transition } from './scripts';
const day = 86400000;
const minute = 60000;

export function recover(d: ProjectsDeps, c: Catalog) {
  const torn = d.db.conn
    .prepare(
      "select * from worktrees where state in ('creating','copying','setup','archiving','removing')",
    )
    .all() as Tree[];
  for (const t of torn) {
    if (t.state === 'setup') transition(d, c, t.id, 'ready', 'failed');
    else if (t.state === 'creating') transition(d, c, t.id, 'failed');
    else transition(d, c, t.id, 'ready');
  }
}
async function clean(
  d: ProjectsDeps,
  c: Catalog,
  api: ProjectService,
  t: Tree,
  signal: AbortSignal,
) {
  if (t.is_primary || c.busy(t.id)) return;
  const worktreeId = t.id,
    repoId = t.repo_id;
  if (t.state === 'failed' && t.updated_at < d.clock.now() - day) {
    if (!(await d.workspace.lstat(t.path)))
      await api.removeWorktree(
        { worktreeId },
        { principal: 'system', clientId: 'cleanup', signal },
      );
    return;
  }
  if (t.state !== 'ready') return;
  const at = eligible(d, t);
  if (!at) return;
  const w = c.resolve(t.id);
  const checked = await commands(
    d,
    w.root,
    signal,
  )(['status', '--porcelain=v2', '-z', '--untracked-files=all']);
  if (checked.data || c.busy(t.id)) return;
  const due = d.db.conn
    .prepare(
      "select max(at) from events where name='worktree.cleanup_scheduled' and json_extract(payload,'$.worktreeId')=? and at>=?",
    )
    .pluck()
    .get(t.id, at) as number | null;
  if (!due)
    d.db.write((tx) => {
      publishEvent(d, tx, 'worktree.cleanup_scheduled', 'system', { repoId, worktreeId });
      c.feed(tx, repoId, worktreeId);
    });
  else if (due <= d.clock.now() - day)
    await api.removeWorktree({ worktreeId }, { principal: 'system', clientId: 'cleanup', signal });
}
export async function maintenance(
  d: ProjectsDeps,
  c: Catalog,
  api: ProjectService,
  signal: AbortSignal,
  pruning = true,
) {
  const interval = Number.parseInt(String(d.settings.get('git.autoFetch') ?? '15m'), 10);
  const ids = d.db.conn
    .prepare("select id,last_fetch_at from repos where host_id is null and trust='trusted'")
    .all() as { id: string; last_fetch_at: number | null }[];
  for (const { id, last_fetch_at } of ids) {
    if (signal.aborted) return;
    try {
      if (c.projects.busy(id) || !c.trusted(c.row(id))) continue;
      const primary = c.primary(id);
      if (
        [5, 15, 60].includes(interval) &&
        (!last_fetch_at || last_fetch_at <= d.clock.now() - interval * minute)
      ) {
        await Promise.resolve(
          api.fetch({ repoId: id }, { principal: 'system', clientId: 'background', signal }),
        ).catch(() => undefined);
      }
      if (pruning) {
        await c.authority(primary, signal);
        await prune(d, primary, signal);
        await commands(d, primary.root, signal)(['worktree', 'prune']);
      }
      for (const tree of c.trees(id)) await clean(d, c, api, tree, signal);
    } catch {
      continue;
    }
  }
}
export function schedule(d: ProjectsDeps, c: Catalog, api: ProjectService, signal: AbortSignal) {
  recover(d, c);
  let lastPrune: number | undefined;
  let pending: Promise<void> | undefined;
  let cancel = () => {};
  function start() {
    if (signal.aborted) return;
    const due = lastPrune === undefined || d.clock.now() - lastPrune >= day;
    if (due) lastPrune = d.clock.now();
    pending = maintenance(d, c, api, signal, due)
      .catch(() => undefined)
      .finally(() => {
        if (!signal.aborted) cancel = d.clock.setTimer(minute, start);
      });
  }
  cancel = d.clock.setTimer(minute, start);
  return async () => {
    cancel();
    await pending;
  };
}
