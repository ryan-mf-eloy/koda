import type * as z from 'zod';
import type { TakeoverFrameSchema, TakeoverInput } from '@koda/contracts/entities/computer';
import { KodaError, toIso, Waker, type Clock, type Logger } from '../../kernel';
import type { BrowserPages } from '../browser/ports';
import type { LiveSession } from '../session/live-session';
import type { Machine } from '../session/machine';
import { dispatch } from './dispatch';
import { startScreencast, type Screencast } from './screencast';

const HEARTBEAT_MS = 15_000;
/** Inputs of one session that a repeat is known by. */
const REMEMBERED = 1_000;

export type TakeoverItem = z.infer<typeof TakeoverFrameSchema>;
export type TakeoverEvent =
  | { type: 'items'; items: TakeoverItem[]; cursor: number }
  | { type: 'heartbeat'; at: string }
  | { type: 'end'; reason: 'completed' };

interface Shared {
  cast: Screencast;
  /** In the order in which they came. The first one has the picture and the input (R4452). */
  viewers: { clientId: string; wake: () => void }[];
  inputs: Set<string>;
  tail: Promise<unknown>;
}

/**
 * The page of a browser while the person has it (L23 §5.8). A picture goes to the client that watches
 * and to nothing else. An input goes to the page and to nothing else: no log, no event, no error
 * names what it was.
 */
export function createTakeoverView(deps: {
  clock: Clock;
  logger: Logger;
  machine: Pick<Machine, 'need'>;
  pages: Pick<BrowserPages, 'active' | 'cdp'>;
}) {
  const { clock, machine, pages } = deps;
  const shared = new Map<string, Shared>();

  function taken(id: string): LiveSession {
    const live = machine.need(id);
    if (live.row.state !== 'taken_over' || live.kind !== 'browser')
      throw new KodaError('computer.not_taken_over');
    return live;
  }

  function join(live: LiveSession): Shared {
    const known = shared.get(live.id);
    if (known) return known;
    const view: Shared = {
      cast: startScreencast({ clock, pages }, live.actor.runId, () => {
        for (const { wake } of [...view.viewers]) wake();
      }),
      viewers: [],
      inputs: new Set(),
      tail: Promise.resolve(),
    };
    shared.set(live.id, view);
    return view;
  }

  async function* watch(
    live: LiveSession,
    clientId: string,
    signal: AbortSignal,
  ): AsyncGenerator<TakeoverEvent> {
    const view = join(live);
    const waker = new Waker<'change'>(clock);
    const viewer = { clientId, wake: () => waker.notify('change') };
    view.viewers.push(viewer);
    live.watchers.add(viewer.wake);
    let seen = 0;
    let first = false;
    try {
      while (!signal.aborted) {
        if (live.row.state !== 'taken_over') {
          yield { type: 'end', reason: 'completed' };
          return;
        }
        const frame = view.cast.frame();
        const mine = view.viewers[0]?.clientId === clientId;
        // The first viewer left: this one gets the picture that is there.
        if (frame && (frame.n > seen || (mine && !first))) {
          seen = frame.n;
          first = mine;
          const { widthPx, heightPx } = frame;
          const jpeg = mine ? frame.jpeg : null;
          yield {
            type: 'items',
            items: [{ jpeg, at: toIso(frame.at), widthPx, heightPx }],
            cursor: seen,
          };
          // It comes back for the next one, so the last one went out.
          if (mine) view.cast.taken();
          continue;
        }
        const reason = await waker.wait(HEARTBEAT_MS, signal);
        if (reason === 'abort') return;
        if (reason === 'timeout') yield { type: 'heartbeat', at: toIso(clock.now()) };
      }
    } finally {
      live.watchers.delete(viewer.wake);
      view.viewers.splice(view.viewers.indexOf(viewer), 1);
      if (view.viewers.length === 0) {
        shared.delete(live.id);
        view.cast.stop();
      }
      for (const { wake } of view.viewers) wake();
    }
  }

  return {
    /** Rejects with `computer.not_found` or `computer.not_taken_over` before the stream begins. */
    open(id: string, clientId: string, signal: AbortSignal): AsyncGenerator<TakeoverEvent> {
      if (signal.aborted) throw new KodaError('rpc.cancelled');
      return watch(taken(id), clientId, signal);
    },
    async input(id: string, clientId: string, inputId: string, event: TakeoverInput) {
      const live = taken(id);
      const view = shared.get(id);
      if (!view || view.viewers[0]?.clientId !== clientId)
        throw new KodaError('computer.not_taken_over');
      if (view.inputs.has(inputId)) return;
      view.inputs.add(inputId);
      if (view.inputs.size > REMEMBERED) {
        const [oldest] = view.inputs;
        if (oldest !== undefined) view.inputs.delete(oldest);
      }
      const turn = view.tail.then(async () => {
        const [frame, cdp] = [view.cast.frame(), view.cast.cdp()];
        // The person ended it while this one waited.
        if (live.row.state !== 'taken_over' || !frame || !cdp) return;
        await dispatch(cdp, frame, event);
      });
      // The error of the browser can hold the input. The next picture shows what happened.
      view.tail = turn.catch(() =>
        deps.logger.debug('computer.takeover_input_lost', { computerSessionId: id }),
      );
      await view.tail;
    },
  };
}
export type TakeoverView = ReturnType<typeof createTakeoverView>;
