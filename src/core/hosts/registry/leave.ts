import { publishEvent, type WriteTx } from '../../db';
import { isKodaError, KodaError } from '../../kernel';
import type { HostHold, HostLink } from '../ports';
import type { Caller, HostOwedView, RegistryDeps } from './deps';
import { entity } from './edit';
import { hostChanged } from './records';
import type { HostRow } from './rows';

/** Takes Koda off a host, at once or as soon as the host answers (L24b §5.23). */

/** How long a person waits for a host before it counts as out of reach. */
const PATIENCE_MS = 30_000;

export function owedView(row: HostRow, reachable: boolean): HostOwedView {
  return {
    hostId: row.id,
    name: row.name,
    reachable,
    lastSeenAt: row.last_seen_at === null ? null : new Date(row.last_seen_at).toISOString(),
    // An agentless host has none of these.
    lastSyncAt: null,
    uninstalls: [],
    vaultRefs: [],
    oauthGrants: [],
    cleanupPending: row.cleanup_pending,
    stopsOwed: 0,
    pausesOwed: 0,
    controlsOwed: 0,
  };
}

/** Goes on without its caller when `signal` ends first. */
async function waited(work: Promise<void>, signal: AbortSignal): Promise<void> {
  work.catch(() => undefined);
  await Promise.race([
    work,
    new Promise<never>((_, reject) => {
      const end = () => reject(new KodaError('rpc.timeout'));
      if (signal.aborted) end();
      else signal.addEventListener('abort', end, { once: true });
    }),
  ]);
}

export function createLeaving(deps: RegistryDeps) {
  const { db, rows, links, clock, logger } = deps;
  const owed = deps.owed ?? owedView;
  /** An archived host is tried until its cleanup is done, and for nothing else. */
  const owing = new Map<string, HostHold>();

  /** One at a time for each link: a person may ask again while the first one still reads. */
  const settling = new WeakMap<HostLink, Promise<void>>();

  /** Runs before anybody uses a new link, so that nothing of the next work is deleted. */
  function settle(link: HostLink, signal: AbortSignal): Promise<void> {
    const known = settling.get(link);
    if (known) return known;
    const work = settleOnce(link, signal).finally(() => settling.delete(link));
    settling.set(link, work);
    return work;
  }
  async function settleOnce(link: HostLink, signal: AbortSignal): Promise<void> {
    const { hostId } = link;
    if (!rows.get(hostId).cleanup_pending) return;
    try {
      await deps.remove(link, signal);
    } catch (error) {
      if (signal.aborted || (isKodaError(error) && error.code === 'host.offline')) throw error;
      logger.warn('host cleanup failed', { hostId, error });
      return;
    }
    const commit = (tx: WriteTx) => {
      rows.update(tx, hostId, { cleanup_pending: false, core_state: 'none', core_version: null });
      deps.left?.(tx, hostId, 'host_removed');
      if (rows.get(hostId).archived_at !== null)
        deps.secrets.deleteOwned(tx, 'host', hostId, 'system');
      hostChanged(deps, tx, hostId);
    };
    if (deps.forgetting) await deps.forgetting(hostId, commit);
    else db.write(commit);
  }

  const unlisten = links.onStatus((id, { state }) => {
    if (state !== 'online') return;
    const row = rows.find(id);
    if (row?.archived_at == null) return;
    // What failed on an open link is tried again at the next one, not all day on this one.
    owing.get(id)?.release();
    owing.delete(id);
    if (!row.cleanup_pending) links.drop(id);
  });

  function owe(id: string): void {
    if (owing.has(id)) return;
    owing.set(id, links.hold(id));
    void links.need(id).catch(() => undefined);
  }

  /** True when nothing of Koda is left there. */
  async function clean(id: string, signal: AbortSignal | undefined): Promise<boolean> {
    const row = rows.get(id);
    // Nobody ever got past its login.
    if (row.platform === null) return true;
    db.write((tx) => {
      rows.update(tx, id, { cleanup_pending: true });
      deps.leaving?.(tx, id);
      hostChanged(deps, tx, id);
    });
    const late = new AbortController();
    const cancel = clock.setTimer(PATIENCE_MS, () => late.abort());
    const both = signal ? AbortSignal.any([signal, late.signal]) : late.signal;
    try {
      const link = links.current(id);
      if (link) await waited(onOpen(link), both);
      else await links.need(id, both);
    } catch (error) {
      if (signal?.aborted) throw new KodaError('rpc.cancelled');
      logger.info('host is out of reach for its cleanup', { hostId: id, error });
    } finally {
      cancel();
    }
    return !rows.get(id).cleanup_pending;
  }

  /** Only the end of the link stops it. What a host still has to tell may take longer (R5134). */
  async function onOpen(link: HostLink): Promise<void> {
    const lost = new AbortController();
    void link.lost.then(() => lost.abort());
    await settle(link, lost.signal);
    const row = rows.find(link.hostId);
    if (row?.archived_at != null && !row.cleanup_pending) links.drop(row.id);
  }

  return {
    settle,
    /** At the start of the Core: what an archived host still has. */
    resume(): void {
      for (const row of rows.all())
        if (row.archived_at !== null && row.cleanup_pending) owe(row.id);
    },

    async forget(id: string, { signal }: Caller) {
      rows.get(id);
      if (deps.work.of(id).runs > 0) throw new KodaError('host.busy');
      const removed = await clean(id, signal);
      return { removed, unreachable: !removed, owed: owed(rows.get(id), removed) };
    },

    async archive(id: string, { principal, signal }: Caller) {
      const before = rows.get(id);
      const { runs, worktrees } = deps.work.of(id);
      const jumps = rows.behind(id).length;
      if (runs + worktrees + jumps > 0)
        throw new KodaError('host.in_use', { params: { runs, worktrees, hosts: jumps } });
      const done = before.archived_at === null ? await clean(id, signal) : !before.cleanup_pending;
      const cleanup = done ? ('done' as const) : ('pending' as const);
      db.write((tx) => {
        rows.update(tx, id, { archived_at: before.archived_at ?? clock.now() });
        // Until then the copies of its sessions stay, because more of them is still to come.
        if (done) {
          deps.left?.(tx, id, 'host_removed');
          deps.secrets.deleteOwned(tx, 'host', id, principal);
        }
        if (before.archived_at === null)
          publishEvent(
            deps,
            tx,
            'host.archived',
            principal,
            { hostId: before.id, cleanup },
            entity(id),
          );
        hostChanged(deps, tx, id);
      });
      if (done) links.drop(id);
      else owe(id);
      return { ok: true as const, cleanup, owed: owed(rows.get(id), done) };
    },

    /** Nobody tries to reach it any more (§5.23 `hosts.abandon`). */
    abandoned(id: string): void {
      owing.get(id)?.release();
      owing.delete(id);
      links.drop(id);
    },

    stop(): void {
      unlisten();
      for (const hold of owing.values()) hold.release();
      owing.clear();
    },
  };
}
