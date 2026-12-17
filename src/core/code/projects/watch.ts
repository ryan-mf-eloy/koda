import { publishEvent } from '../../db';
import type { WatchHandle } from '../../workspace';
import type { WorkingCopy } from '../ports';
import type { ProjectsDeps } from './ports';
import type { Catalog } from './catalog';
import { status } from './status';
import { exclusive } from './shared';
type Watch = {
  handle?: WatchHandle;
  cancel?: () => void;
  idle?: () => void;
  polling: boolean;
  head: string;
  dirty: boolean;
  refreshing?: boolean;
  trailing?: boolean;
};
export function monitor(d: ProjectsDeps, c: Catalog, stop: AbortSignal) {
  const watches = new Map<string, Watch>();
  const lock = exclusive();
  const running = new Set<Promise<unknown>>();
  function forget(id: string) {
    const watch = watches.get(id);
    watch?.cancel?.();
    watch?.idle?.();
    watch?.handle?.[Symbol.dispose]();
    watches.delete(id);
  }
  function schedule(id: string, watch: Watch) {
    if (stop.aborted || watches.get(id) !== watch) return;
    if (watch.refreshing) {
      watch.trailing = true;
      return;
    }
    watch.refreshing = true;
    const task = refresh(id, stop, true)
      .catch(() => undefined)
      .finally(() => {
        running.delete(task);
        watch.refreshing = false;
        if (watch.polling) poll(id, watch);
        else if (watch.trailing) {
          watch.trailing = false;
          schedule(id, watch);
        }
      });
    running.add(task);
  }
  function poll(id: string, watch: Watch) {
    if (stop.aborted || watches.get(id) !== watch) return;
    watch.cancel?.();
    watch.trailing = false;
    watch.cancel = d.clock.setTimer(watch.polling ? 5000 : 300, () => schedule(id, watch));
  }
  function attach(w: WorkingCopy, ignored: string[], head: string) {
    const id = w.worktreeId;
    forget(id);
    const watch: Watch = { head, polling: false, dirty: false };
    watches.set(id, watch);
    const ignore = ['node_modules', 'dist', 'build', 'target', '.venv', 'venv'].map(
      (dir) => '**/' + dir + '/**',
    );
    for (const entry of ignored) ignore.push(entry.endsWith('/') ? entry + '**' : entry);
    try {
      watch.handle = d.workspace.watch(w.root, { recursive: true, ignore }, (e) => {
        const path = e.path?.replaceAll('\\', '/');
        if (path?.startsWith('.git/') && !/^\.git\/(HEAD|index|refs\/)/.test(path)) return;
        if (path?.endsWith('.gitignore')) watch.dirty = true;
        poll(id, watch);
      });
      watch.polling = watch.handle.mode === 'polling';
      if (watch.polling) watch.handle[Symbol.dispose]();
    } catch {
      watch.polling = true;
    }
    if (watch.polling) poll(id, watch);
    return watch;
  }
  function renew(id: string, watch: Watch) {
    watch.idle?.();
    watch.idle = d.clock.setTimer(60000, () => {
      if (c.busy(id)) renew(id, watch);
      else forget(id);
    });
  }
  function refresh(id: string, signal = stop, notify = false) {
    return lock.run(id, async () => {
      const w = c.resolve(id);
      const existing = watches.get(id);
      const replace =
        !existing || existing.dirty || (!existing.polling && existing.handle?.mode === 'polling');
      const { state, head, ignored, added, removed } = await status(d, c, w, signal, replace);
      stop.throwIfAborted();
      signal.throwIfAborted();
      const t = c.tree(id);
      const watched = replace ? attach(w, ignored, head) : existing;
      if (!notify || replace) renew(id, watched);
      state.polling = watched.polling;
      const changed = t.branch !== state.branch || t.added !== added || t.removed !== removed;
      const headChanged = !!existing && head !== existing.head && !!head;
      if (changed || notify || headChanged)
        d.db.write((tx) => {
          if (changed)
            tx.conn
              .prepare('update worktrees set added=?,removed=?,branch=?,updated_at=? where id=?')
              .run(added, removed, state.branch, d.clock.now(), id);
          if (headChanged)
            publishEvent(d, tx, 'worktree.head_changed', 'system', { worktreeId: t.id, head });
          c.feed(tx, t.repo_id, id);
        });
      watched.head = head;
      return { value: state, changeSeq: d.feed.head() };
    });
  }
  return {
    refresh,
    forget,
    async close() {
      for (const id of watches.keys()) forget(id);
      await Promise.allSettled(running);
    },
  };
}
export type Monitor = ReturnType<typeof monitor>;
