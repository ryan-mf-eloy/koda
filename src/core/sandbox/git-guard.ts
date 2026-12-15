import { lstatSync, rmSync, watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import { GIT_REDIRECTS } from './profile';

/**
 * Linux: the library can deny the creation of an absent path only by mounting a placeholder git
 * cannot read, so `<gitdir>/commondir` and a linked worktree's `gitdir`, absent when a confined
 * command starts, are watched instead while it runs (adv-m3 guardrails #6). One that appears is
 * removed at once (inotify), and again when the command ends; existing ones are read-only in the
 * profile. A command can therefore never leave git pointed at a config and hooks it wrote, which
 * the next unsandboxed `git status` (the user's, the IDE's) would run.
 */

export interface GitGuard {
  /** Stops watching, removes what still appeared, and returns every path removed. */
  stop(): string[];
}

const kindOf = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

/** The gitdirs to watch: each one and its linked worktrees' gitdirs (`worktrees/<name>`). */
function watchedDirs(gitDirs: readonly string[], listDir: (p: string) => readonly string[]) {
  return gitDirs.flatMap((dir) => [
    dir,
    ...listDir(join(dir, 'worktrees')).map((name) => join(dir, 'worktrees', name)),
  ]);
}

export function guardGitRedirects(
  gitDirs: readonly string[],
  listDir: (path: string) => readonly string[],
  onRemoved: (path: string) => void,
): GitGuard {
  const absent = new Set<string>();
  for (const dir of watchedDirs(gitDirs, listDir)) {
    for (const name of GIT_REDIRECTS) {
      const path = join(dir, name);
      if (!kindOf(path)) absent.add(path);
    }
  }
  const removed: string[] = [];
  const sweep = (path: string) => {
    if (!absent.has(path) || !kindOf(path)) return;
    try {
      rmSync(path, { recursive: true, force: true });
      removed.push(path);
      onRemoved(path);
    } catch {
      // Removed again at stop.
    }
  };
  const watchers: FSWatcher[] = [];
  for (const dir of new Set([...absent].map((p) => join(p, '..')))) {
    try {
      const watcher = watch(dir, { persistent: false }, (_event, name) => {
        if (typeof name === 'string') sweep(join(dir, name));
      });
      watcher.on('error', () => undefined);
      watchers.push(watcher);
    } catch {
      // A gitdir that vanished: nothing left there to redirect.
    }
  }
  return {
    stop() {
      for (const watcher of watchers) watcher.close();
      for (const path of absent) sweep(path);
      return removed;
    },
  };
}
