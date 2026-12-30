import type * as z from 'zod';
import type { TakeoverFrameSchema, TakeoverInput } from '@koda/contracts/entities/computer';
import { isKodaError, KodaError, toIso, Waker, type Clock, type Logger } from '../../kernel';

const HEARTBEAT_MS = 15_000;
/** Inputs of one session that a repeat is known by. */
const REMEMBERED = 1_000;

export type TakeoverItem = z.infer<typeof TakeoverFrameSchema>;
export type TakeoverEvent =
  | { type: 'items'; items: TakeoverItem[]; cursor: number }
  | { type: 'heartbeat'; at: string }
  | { type: 'end'; reason: 'completed' };

/** A session of this Core, or one of a host that this desktop has a copy of. */
export interface TakenSession {
  readonly id: string;
  /** The person has it now. */
  taken(): boolean;
  /** Called after each change of the state. */
  readonly watchers: Set<() => void>;
}

export interface TakenFrame {
  jpeg: string;
  /** Counts up. */
  n: number;
  at: number;
  widthPx: number;
  heightPx: number;
}

/** The page of such a session: in the browser here, or at the other end of a link (L23 §5.11). */
export interface TakenPage {
  frame(): TakenFrame | null;
  /** The last picture went out. A slow client gets fewer. */
  taken(): void;
  /** Rejects when the input could not go in. */
  send(event: TakeoverInput, inputId: string): Promise<void>;
  stop(): void;
}

export interface TakenPages {
  /** Rejects with `computer.not_found` or `computer.not_taken_over`. */
  session(id: string): TakenSession;
  page(id: string, changed: () => void): TakenPage;
}

interface Shared {
  page: TakenPage;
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
export function createTakeoverView(deps: { clock: Clock; logger: Logger; pages: TakenPages }) {
  const { clock, pages } = deps;
  const shared = new Map<string, Shared>();

  function join(live: TakenSession): Shared {
    const known = shared.get(live.id);
    if (known) return known;
    const view: Shared = {
      page: pages.page(live.id, () => {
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
    live: TakenSession,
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
        if (!live.taken()) {
          yield { type: 'end', reason: 'completed' };
          return;
        }
        const frame = view.page.frame();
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
          if (mine) view.page.taken();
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
        view.page.stop();
      }
      for (const { wake } of view.viewers) wake();
    }
  }

  return {
    /** Rejects with `computer.not_found` or `computer.not_taken_over` before the stream begins. */
    open(id: string, clientId: string, signal: AbortSignal): AsyncGenerator<TakeoverEvent> {
      if (signal.aborted) throw new KodaError('rpc.cancelled');
      return watch(pages.session(id), clientId, signal);
    },
    async input(id: string, clientId: string, inputId: string, event: TakeoverInput) {
      const live = pages.session(id);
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
        // The person ended it while this one waited.
        if (live.taken()) await view.page.send(event, inputId);
      });
      // The error of the browser can hold the input. The next picture shows what happened.
      const settled = turn.catch((error: unknown) => {
        deps.logger.debug('computer.takeover_input_lost', { computerSessionId: id });
        // No picture will show that the host of the page is away.
        if (isKodaError(error) && error.code === 'host.offline') throw error;
      });
      view.tail = settled.catch(() => undefined);
      await settled;
    },
  };
}
export type TakeoverView = ReturnType<typeof createTakeoverView>;
