import { watch as fsWatch, type FSWatcher } from 'node:fs';
import { matchesGlob } from 'node:path';
import type { Clock } from '../../kernel';
import type { WatchEvent, WatchHandle } from '../ports';
import { walk } from './list';
import { NO_IGNORE } from './gitignore';
import { errno } from './verified';

/**
 * `watch` (L08 §5.7): `fs.watch` where it works; when the OS refuses a native watcher (`ENOSPC`,
 * `EMFILE`) the handle falls back to polling on the kernel clock and says so in `mode`.
 */

export const LOCAL_POLL_MS = 2_000;

function ignored(path: string | null, ignore: readonly string[]): boolean {
  return path !== null && ignore.some((g) => matchesGlob(path, g));
}

function poller(
  clock: Clock,
  root: string,
  recursive: boolean,
  emit: (e: WatchEvent) => void,
): () => void {
  let previous = new Map<string, number>();
  let stopped = false;
  let cancel: () => void = () => undefined;
  const scan = async () => {
    const { entries } = await walk(root, {
      depth: recursive ? 32 : 1,
      hidden: true,
      ignore: NO_IGNORE,
      cap: 50_000,
    });
    const next = new Map(entries.map((e) => [e.name, e.mtimeMs] as const));
    for (const [path, mtime] of next) {
      const before = previous.get(path);
      if (before === undefined) emit({ kind: 'rename', path });
      else if (before !== mtime) emit({ kind: 'change', path });
    }
    for (const path of previous.keys()) if (!next.has(path)) emit({ kind: 'rename', path });
    previous = next;
  };
  const tick = () => {
    if (stopped) return;
    void scan().finally(() => {
      if (!stopped) cancel = clock.setTimer(LOCAL_POLL_MS, tick);
    });
  };
  void walk(root, { depth: recursive ? 32 : 1, hidden: true, ignore: NO_IGNORE, cap: 50_000 }).then(
    ({ entries }) => {
      previous = new Map(entries.map((e) => [e.name, e.mtimeMs] as const));
      if (!stopped) cancel = clock.setTimer(LOCAL_POLL_MS, tick);
    },
  );
  return () => {
    stopped = true;
    cancel();
  };
}

export function watchLocal(
  clock: Clock,
  path: string,
  opts: { recursive: boolean; ignore: readonly string[]; forcePolling?: boolean },
  onEvent: (event: WatchEvent) => void,
): WatchHandle {
  const emit = (e: WatchEvent) => {
    if (!ignored(e.path, opts.ignore)) onEvent(e);
  };
  let watcher: FSWatcher | null = null;
  if (!opts.forcePolling) {
    try {
      watcher = fsWatch(path, { recursive: opts.recursive }, (kind, file) =>
        emit({ kind: kind === 'change' ? 'change' : 'rename', path: file ? String(file) : null }),
      );
      watcher.on('error', () => undefined);
    } catch (error) {
      const code = errno(error);
      if (code !== 'ENOSPC' && code !== 'EMFILE') throw error;
    }
  }
  if (watcher) {
    const w = watcher;
    return {
      mode: 'native',
      pollIntervalMs: null,
      [Symbol.dispose]: () => w.close(),
    };
  }
  const stop = poller(clock, path, opts.recursive, emit);
  return { mode: 'polling', pollIntervalMs: LOCAL_POLL_MS, [Symbol.dispose]: stop };
}
