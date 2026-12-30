import { desktopServesContract } from '@koda/contracts/link';
import { linkClient, type LinkChannel } from '../../link';
import type { HostlinkServices } from '../link';
import { createCalls } from './calls';
import { createFlush } from './flush';
import { createGate } from './gate';
import { OFFLINE, type HomeClient, type HostHomeDeps } from './ports';
import { createDeferred, MOST_PENDING } from './store';
import { createWorkerEnds } from './workers';

export type * from './ports';
export { isRead } from './procedure';

/**
 * What the tools of a run here use instead of an owner of their own (L24b §5.19): memories,
 * knowledge, tasks, routines, skills and workers are the desktop's. Without a link a write waits
 * in the database of this host and the run goes on.
 */
export function createHostHome(deps: HostHomeDeps) {
  const { db, clock } = deps;
  const gate = createGate();
  const store = createDeferred(db);
  const calls = createCalls(deps, gate, store);
  const workers = createWorkerEnds(deps);
  let home: HomeClient | undefined;

  const services: Pick<HostlinkServices, 'deferred' | 'workers'> = {
    deferred: { flush: createFlush(deps, gate, store) },
    workers: { result: workers.result },
  };
  /** A call of this run that waits for the desktop and has no answer yet. */
  const parked = db.conn
    .prepare(
      `select d.state from deferred_home_calls d join tool_calls t on t.step_id = d.call_id
        where d.run_id = ? and t.status = 'running' order by d.state limit 1`,
    )
    .pluck();

  return {
    services,
    read: calls.read,
    write: calls.write,
    park: calls.park,
    workerEnd: workers.ended,
    onFinished: workers.wake,
    /** Runs with each new link, before its first call. */
    onLink(channel: LinkChannel): void {
      home = linkClient(channel, desktopServesContract, { clock, gone: OFFLINE }).home;
      const link = gate.opened(home, channel);
      void channel.closed.then(() => {
        calls.lost();
        gate.closed(link);
      });
    },
    onHello: () => gate.greeted(),
    /** Nobody can be asked now. */
    away: () => gate.reads() === undefined,
    /** This call went to the desktop before, or waits for it. */
    asked: (callId: string) => store.find(callId) !== undefined,
    inputOf: (callId: string): unknown => store.find(callId)?.input_json,
    /** The desktop of the newest link, for tests of what it accepts. */
    desktop: () => home,
    /** Whether a run that waits for its desktop still has to (L06 §4.2 `home`). */
    holds(runId: string, heldSince: number): boolean {
      if (clock.now() - heldSince >= deps.patienceMs()) return false;
      const state = parked.get(runId) as string | undefined;
      return state === undefined ? store.pending() >= MOST_PENDING : state === 'pending';
    },
  };
}
export type HostHome = ReturnType<typeof createHostHome>;
