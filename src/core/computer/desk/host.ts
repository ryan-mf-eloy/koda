import type { Display } from '@koda/contracts/computer-bridge';
import { DriverOpenedSchema, DriverPointSchema } from '@koda/contracts/computer-driver';
import type { BridgeParams, BridgeResult } from '@koda/contracts/host-bridge';
import * as z from 'zod';
import { KodaError, type Clock } from '../../kernel';
import { inputDriver, type DriverCalls } from '../desktop/port';
import type { DesktopCall, DesktopHost } from '../ports';
import type { DeskActivity } from './person';
import { connectDesk, DESK_ANSWER_MS, type DeskLine, type DeskPipe } from './pipe';
import { qoiLimit, readQoi } from './qoi';

/** A session starts right after the look at the screens. Nothing runs on a host for a look alone. */
const UNUSED_MS = 30_000;

const Pixels = z.int().min(1).max(32_767);
const Place = z.int().min(-32_768).max(32_767);
const Screens = z
  .array(
    z.strictObject({
      name: z.string().min(1).max(64),
      primary: z.boolean(),
      x: Place,
      y: Place,
      width: Pixels,
      height: Pixels,
    }),
  )
  .min(1)
  .max(32);
const Ago = z.number().min(0).nullable();
const Seen = z.strictObject({
  cursor: DriverPointSchema.nullable(),
  injectedAgoMs: Ago,
  personAgoMs: Ago,
});
const Nothing = z.null();

type Calls = { [M in DesktopCall]: (params: BridgeParams<M>) => Promise<BridgeResult<M>> };

export interface DeskHost extends DesktopHost {
  onStopped(listener: () => void): () => void;
  activity(): Promise<DeskActivity>;
  close(): void;
}

/** The driver takes whole pixels. */
const whole = (value: unknown): unknown =>
  typeof value === 'object' && value !== null && 'x' in value && 'y' in value
    ? { x: Math.round(Number(value.x)), y: Math.round(Number(value.y)) }
    : value;

/** The screen of a host as a session of L23 uses it, behind its `koda-desk`. */
export function createDeskHost(deps: {
  clock: Clock;
  /** Starts it, or connects to the one that runs. */
  open(): Promise<DeskPipe>;
  /** The language of the sign on the screen. */
  locale(): string;
}): DeskHost {
  const { clock } = deps;
  const listeners = {
    lost: new Set<() => void>(),
    displays: new Set<() => void>(),
    stopped: new Set<() => void>(),
  };
  const tell = (about: keyof typeof listeners) => {
    for (const listener of [...listeners[about]]) listener();
  };
  const hear = (about: keyof typeof listeners) => (listener: () => void) => {
    listeners[about].add(listener);
    return () => void listeners[about].delete(listener);
  };
  let line: Promise<DeskLine> | undefined;
  /** The sign is on the screen. */
  let shown = false;
  let unused: (() => void) | undefined;

  function connected(): Promise<DeskLine> {
    unused?.();
    unused = shown ? undefined : clock.setTimer(UNUSED_MS, close);
    line ??= start();
    return line;
  }

  function start(): Promise<DeskLine> {
    const opening: Promise<DeskLine> = deps.open().then((pipe) =>
      connectDesk({
        pipe,
        clock,
        onNews: tell,
        onLost() {
          if (line === opening) line = undefined;
          if (!shown) return;
          shown = false;
          tell('lost');
        },
      }),
    );
    opening.catch(() => {
      if (line === opening) line = undefined;
    });
    return opening;
  }

  function close() {
    unused?.();
    unused = undefined;
    shown = false;
    const open = line;
    line = undefined;
    open?.then((desk) => desk.close()).catch(() => undefined);
  }

  const ask: DriverCalls['ask'] = async (request, schema, limitMs) =>
    (await connected()).ask(
      Object.fromEntries(
        Object.entries(request).map(([name, value]) => [name, whole(value)]),
      ) as typeof request,
      schema,
      limitMs,
    );

  async function screens(): Promise<Display[]> {
    const found = await ask({ op: 'displays' }, Screens);
    return found.map(({ name, primary, x, y, width, height }) => {
      return { id: name, label: name, primary, x, y, widthPx: width, heightPx: height, scale: 1 };
    });
  }

  async function capture(displayId: string, widthPx: number, heightPx: number) {
    const request = { op: 'capture', display: displayId } as const;
    const file = await (await connected()).picture(request, qoiLimit(widthPx, heightPx));
    return { bitmap: readQoi(file, widthPx, heightPx), widthPx, heightPx };
  }

  const fine = () => Promise.resolve({ ok: true as const });
  const unsupported = () => Promise.reject(new KodaError('computer.unsupported'));
  async function activity(): Promise<DeskActivity> {
    const { cursor, injectedAgoMs, personAgoMs } = await ask({ op: 'activity' }, Seen);
    const at = (ago: number | null) => (ago === null ? null : clock.monotonic() - ago);
    return { cursor, lastInjectedAt: at(injectedAgoMs), personAt: at(personAgoMs) };
  }

  const calls: Calls = {
    'computer.displays': async () => ({ displays: await screens() }),
    'computer.capture': ({ displayId, size }) => capture(displayId, size.widthPx, size.heightPx),
    'computer.startDriver': unsupported,
    async 'computer.indicator.show'({ displayId, agentName }) {
      const sign = { op: 'show', display: displayId, agent: agentName, locale: deps.locale() };
      await ask(sign, Nothing);
      shown = true;
      unused?.();
      return { ok: true };
    },
    async 'computer.indicator.update'({ actionKey }) {
      // The program has the words. A key ends with what the agent does.
      if (shown) await ask({ op: 'say', action: actionKey?.split('.').at(-1) ?? null }, Nothing);
      return { ok: true };
    },
    'computer.indicator.hide'() {
      close();
      return fine();
    },
    // The question is a card of the desktop. Nobody answers it at the host.
    'computer.approvalPanel.show': fine,
    'computer.approvalPanel.update': fine,
    'computer.approvalPanel.hide': fine,
    async 'computer.selfTest'({ kind }) {
      if (kind === 'input') {
        const ok = await ask({ op: 'selfTest' }, z.boolean());
        return ok ? { ok } : { ok, reason: 'input_dropped' };
      }
      const [first] = await screens();
      if (first) await capture(first.id, first.widthPx, first.heightPx);
      return { ok: true };
    },
    'computer.wasInjected': () => Promise.resolve({ injected: false }),
    // An X server asks nobody.
    'computer.permissions': () =>
      Promise.resolve({ screen: 'unsupported', accessibility: 'unsupported' }),
    'computer.requestPermission': unsupported,
    'computer.browserProcess': fine,
    async 'os.idleTime'() {
      const { lastInjectedAt, personAt } = await activity();
      const last = Math.max(lastInjectedAt ?? 0, personAt ?? 0);
      return { seconds: Math.max(0, Math.floor((clock.monotonic() - last) / 1_000)) };
    },
  };

  return {
    call: (method, params) => calls[method](params),
    async driver(backend) {
      await ask({ op: 'open', backend }, DriverOpenedSchema);
      return {
        ...inputDriver(backend, ask, DESK_ANSWER_MS),
        activity: async () => {
          const { cursor, lastInjectedAt: at } = await activity();
          // A driver tells it as a time of the day.
          const passed = at === null ? null : clock.monotonic() - at;
          return {
            cursor,
            lastInjectedAt: passed === null ? null : Math.max(0, clock.now() - passed),
          };
        },
      };
    },
    onDriverLost: (listener) => hear('lost')(() => listener('died')),
    onDisplaysChanged: hear('displays'),
    onStopped: hear('stopped'),
    activity,
    close,
  };
}
