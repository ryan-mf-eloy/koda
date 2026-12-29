import {
  DriverRequestSchema,
  MainToDriverSchema,
  type DriverActivity,
  type DriverReply,
  type DriverRequest,
  type DriverToMain,
  type InputBackend,
} from '@koda/contracts/computer-driver';
import { createActions } from './actions';
import { DriverRefusal, type Device } from './device';
import { Journal } from './journal';
import { OwnWindows } from './own-windows';

/** One side of the port to the Core. */
export interface CorePort {
  post(reply: DriverReply): void;
}

export interface DriverDeps {
  /** Opens a backend. Rejects with a `DriverRefusal` when this system has none. */
  open(backend: InputBackend): Promise<Device>;
  now(): number;
  platform: string;
  wait(ms: number): Promise<void>;
  yield(): Promise<void>;
  toMain(message: DriverToMain): void;
}

export interface Driver {
  /** Everything main sends, but `attach`. */
  fromMain(message: unknown): void;
  /** Requests of the Core, in their order. */
  fromCore(message: unknown, port: CorePort): void;
  /** The Core has gone. Nothing stays pressed. */
  coreGone(): void;
}

/** The self-test moves by this and back, because a move by nothing shows nothing (R4543). */
const TEST_STEP = 1;
const TEST_TRIES = 20;
const TEST_MS = 10;

/** The process that moves the pointer and presses the keys, free of Electron (L23 §5.4). */
export function createDriver(deps: DriverDeps): Driver {
  const journal = new Journal(deps.now);
  const windows = new OwnWindows();
  let backend: InputBackend = 'robotjs';
  let device: Promise<Device> | undefined;
  let actions: ReturnType<typeof createActions> | undefined;
  /** Grows with each stop. A request of an older time ends at its next event. */
  let time = 0;
  let queue: Promise<unknown> = Promise.resolve();

  const opened = (): Promise<Device> => {
    device ??= deps.open(backend).then((ready) => {
      actions = createActions({ ...deps, device: ready, journal, windows });
      return ready;
    });
    return device;
  };

  async function releaseAll(): Promise<void> {
    time += 1;
    const ready = await opened();
    journal.record('button');
    ready.releaseAll();
    journal.record('button');
    actions?.forget();
  }

  async function answer(request: DriverRequest, received: number): Promise<unknown> {
    if (request.op === 'open') {
      if (device && request.backend !== backend) device = undefined;
      backend = request.backend;
      await opened();
      return {};
    }
    if (request.op === 'releaseAll') return releaseAll();
    if (!device) throw new DriverRefusal('computer.driver_failed');
    const ready = await device;
    if (request.op === 'cursor') return ready.position();
    if (request.op === 'activity') {
      const activity: DriverActivity = {
        lastInjectedAt: journal.lastInjectedAt,
        cursor: ready.position(),
      };
      return activity;
    }
    if (received !== time) throw new DriverRefusal('computer.driver_failed');
    await actions?.run(request, () => received !== time);
  }

  async function selfTest(): Promise<boolean> {
    const ready = await opened();
    const start = ready.position();
    if (!start) return false;
    for (const step of [TEST_STEP, -TEST_STEP]) {
      journal.record('other');
      ready.move({ x: start.x + step, y: start.y });
      for (let i = 0; i < TEST_TRIES; i += 1) {
        const now = ready.position();
        if (now && (now.x !== start.x || now.y !== start.y)) {
          journal.record('other');
          ready.move(start);
          return true;
        }
        await deps.wait(TEST_MS);
      }
    }
    return false;
  }

  return {
    fromMain(raw) {
      const parsed = MainToDriverSchema.safeParse(raw);
      if (!parsed.success) return;
      const message = parsed.data;
      switch (message.type) {
        case 'attach':
          return;
        case 'computer.windows':
          return windows.update(message);
        case 'releaseAll':
          void releaseAll()
            .catch(() => undefined)
            .then(() => deps.toMain({ type: 'released' }));
          return;
        case 'wasInjected':
          return deps.toMain({
            type: 'wasInjected',
            id: message.id,
            injected: journal.injectedAt(message.at),
          });
        case 'selfTest':
          void selfTest()
            .catch(() => false)
            .then((ok) => deps.toMain({ type: 'selfTest', id: message.id, ok }));
          return;
      }
    },
    fromCore(raw, port) {
      const parsed = DriverRequestSchema.safeParse(raw);
      // Without an id there is nobody to answer. The caller has a limit of its own.
      if (!parsed.success) {
        const id: unknown = (raw as { id?: unknown } | null)?.id;
        if (typeof id === 'number' && Number.isInteger(id) && id > 0)
          port.post({ id, ok: false, code: 'computer.driver_failed' });
        return;
      }
      const request = parsed.data;
      const received = time;
      const run = () =>
        answer(request, received).then(
          (value) => port.post({ id: request.id, ok: true, value: value ?? null }),
          (error: unknown) =>
            port.post({
              id: request.id,
              ok: false,
              // The text of another error can hold what was typed, so only a code leaves.
              code: error instanceof DriverRefusal ? error.code : 'computer.driver_failed',
            }),
        );
      // A release does not wait behind a long text.
      if (request.op === 'releaseAll') void run();
      else queue = queue.then(run, run);
    },
    coreGone() {
      time += 1;
      if (device) void releaseAll().catch(() => undefined);
    },
  };
}
