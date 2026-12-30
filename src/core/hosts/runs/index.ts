import type { WriteTx } from '../../db';
import type { HostRuns } from '../../engine';
import { KodaError } from '../../kernel';
import type { CoreSession, ReconnectStep } from '../link/ports';
import type { LeaveReason } from '../registry/deps';
import { createBundles } from './bundles';
import { createLinkBytes } from './bytes';
import { createHostCommands } from './commands';
import { createDelivery } from './delivery';
import { createDispatch } from './dispatch';
import { createFeed } from './feed';
import { createFollow, type ItemReader } from './follow';
import { createLogJobs } from './jobs';
import { createBackground, isTransport } from './link';
import { createLocalModels } from './local-models';
import { createOutbox, type HostWork } from './outbox';
import { createOwed } from './owed';
import type { HostRunsDeps } from './ports';
import { createPull } from './pull';
import { mirrorsOf, runsOfHost } from './rows';
import { createSettling } from './settle';

export type * from './ports';
export type { ItemReader, WatchItem } from './follow';
export { logJob } from './jobs';

/**
 * The runs of this desktop on hosts with a Core of their own (L24b §4.5, §4.6). The engine writes
 * down what a person wants, this module takes it to the host, and brings the log of the host back.
 */
export function createHostRuns(deps: HostRunsDeps, readers: readonly ItemReader[] = []) {
  const { db, cores, logger } = deps;
  /** Hosts whose reconnect is done. Before that, what is new waits for its place in the order. */
  const open = new Map<string, CoreSession>();
  let stopped = false;
  const background = createBackground(deps, () => stopped);
  const isOpen = (hostId: string) => {
    const session = cores.current(hostId);
    return session !== undefined && open.get(hostId) === session;
  };

  const work: HostWork = {
    dispatch(hostId) {
      if (stopped) return;
      if (isOpen(hostId)) background(hostId, (session) => dispatch.run(session));
      else dispatch.waits(hostId);
    },
    deliver(hostId) {
      if (stopped) return;
      if (isOpen(hostId)) background(hostId, (session) => delivery.all(session));
      else background(hostId, (session) => delivery.stopsOfFrozen(session), 'frozen');
    },
  };
  const owed = createOwed(db);
  const outbox = createOutbox(deps, owed, work);
  const settling = createSettling(deps, { outbox, owed, work });
  const pull = createPull(deps, settling);
  const bundles = createBundles(deps);
  const bytes = createLinkBytes(deps);
  const delivery = createDelivery(deps, { owed, outbox, bundles, pull });
  const local = createLocalModels(deps, bundles);
  const dispatch = createDispatch(deps, {
    ...{ bundles, bytes, outbox, settling, local },
    credentials: (session, runId) => delivery.credentials(session, runId),
  });
  const feed = createFeed(deps, { owed, openedAs: dispatch.openedAs });
  const follow = createFollow(deps, { feed, pull, readers });
  const jobs = createLogJobs(deps);
  const port: HostRuns = { ...outbox.port, ...createHostCommands(deps, { pull, bytes }) };

  /** The reconnect order of L24b §5.28, as far as it is about runs and their logs. */
  const steps: ReconnectStep[] = [
    { number: 2, name: 'owed stops', run: (session) => delivery.stops(session) },
    {
      number: 4,
      name: 'the runs of the host',
      async run(session) {
        db.write((tx) => jobs.running(tx, session.hostId));
        await feed.read(session);
      },
    },
    {
      number: 5,
      name: 'the logs of its sessions',
      async run(session) {
        await follow.start(session, (error) => {
          // Without this stream nothing of the host arrives any more, so the link starts again.
          if (!session.signal.aborted) session.drop();
          if (!stopped && !isTransport(error))
            logger.warn('the log of a host is not followed', { hostId: session.hostId, error });
        });
        db.write((tx) => jobs.done(tx, session.hostId));
      },
    },
    {
      number: 7,
      name: 'starts without an answer',
      async run(session) {
        // What works there already lost its way to the models of this computer with the link.
        await local.settle(session);
        await dispatch.resend(session);
      },
    },
    { number: 8, name: 'credentials', run: (session) => delivery.allCredentials(session) },
    { number: 9, name: 'deleted messages', run: (session) => delivery.deletions(session) },
    { number: 10, name: 'closed sessions', run: (session) => delivery.closes(session) },
    {
      number: 11,
      name: 'waiting messages',
      run({ hostId }) {
        const session = cores.current(hostId);
        if (session) open.set(hostId, session);
        // What came in since its own step goes first.
        work.deliver(hostId);
        work.dispatch(hostId);
        return Promise.resolve();
      },
    },
  ];
  for (const step of steps) cores.step(step);
  cores.onNewDataDirectory((tx, hostId) => settling.renewed(tx, hostId));

  const LINKED = new Set(['linked']);
  const offs = [
    cores.onStatus((hostId, now, before) => {
      if (stopped) return;
      if (now.state === 'frozen') work.deliver(hostId);
      const up = LINKED.has(now.state);
      if (up === LINKED.has(before.state)) return;
      if (up) return dispatch.waits(hostId);
      open.delete(hostId);
      db.write((tx) => {
        settling.behind(tx, hostId);
        jobs.stopped(tx, hostId, isLinkError(now.error) ? null : now.error);
      });
      dispatch.waits(hostId);
    }),
  ];

  const hostsWith = (sql: string) => db.conn.prepare(sql).pluck().all() as string[];
  /** Everything that may have made room, or a way: another limit, or the end of the kill switch. */
  function poke(): void {
    for (const id of hostsWith("select distinct host_id from host_runs where state = 'outbox'"))
      work.dispatch(id);
  }

  return {
    port,
    poke,
    /** The vault is open again: runs that wait for a key get it. */
    unlocked(): void {
      for (const hostId of open.keys())
        background(hostId, (session) => delivery.allCredentials(session));
      poke();
    },
    /**
     * A file that a mirrored message names, when a person or an agent wants to see it. False
     * without a link.
     */
    async fetch(hostId: string, blobId: string): Promise<boolean> {
      const session = cores.current(hostId);
      if (session) await bytes.fetch(session, blobId);
      return session !== undefined;
    },
    /** Every run that the host has by now has its row here afterwards (L24b §5.16). */
    async headers(hostId: string): Promise<void> {
      const session = cores.current(hostId);
      if (!session) throw new KodaError('host.offline', { params: { hostId } });
      await feed.read(session);
    },
    /** Reads again what the host has, when it is there. */
    look(hostId: string): void {
      if (isOpen(hostId))
        background(hostId, async (session) => {
          for (const { id } of mirrorsOf(db, hostId)) await pull.toHead(session, id);
        });
    },
    left: (tx: WriteTx, hostId: string, reason: LeaveReason) => settling.left(tx, hostId, reason),
    forget: jobs.remove,
    start(): void {
      db.write((tx) => {
        jobs.reset(tx);
        // No link is open yet, whatever the last Core knew.
        for (const id of hostsWith(
          "select distinct host_id from sessions where sync_state = 'live' and host_id is not null",
        ))
          settling.behind(tx, id);
      });
      for (const id of hostsWith(
        "select distinct host_id from host_runs where state in ('outbox', 'dispatching', 'accepted')",
      )) {
        dispatch.waits(id);
        deps.meet(id);
      }
    },
    /** Runs that are open on a host, for what is shown before the host is left. */
    openRuns: (hostId: string) => runsOfHost(db, hostId, ['outbox', 'dispatching', 'accepted']),
    stop(): void {
      stopped = true;
      for (const off of offs) off();
      open.clear();
    },
  };
}
export type HostRunsModule = ReturnType<typeof createHostRuns>;

/** A link that ended for one of these says nothing about the copy. */
const isLinkError = (code: string | null): boolean =>
  code === null || (code.startsWith('host.') && code !== 'host.mirror_invalid');
