import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { FakeClock, KodaError } from '../../kernel';
import { createTakeoverView, takenPagesHere } from './index';

const ID = 'cus_01JM0CK0000000000000000001';

function world() {
  const clock = new FakeClock();
  const page = (id: string) => {
    const emitter = new EventEmitter();
    const sent: { method: string; params: unknown }[] = [];
    const cdp = Object.assign(emitter, {
      send: vi.fn((method: string, params: unknown) => {
        sent.push({ method, params });
        return Promise.resolve({});
      }),
    });
    return {
      id,
      cdp,
      sent,
      paint(data: string, deviceWidth = 1_280, deviceHeight = 800) {
        emitter.emit('Page.screencastFrame', {
          data,
          sessionId: sent.length,
          metadata: { deviceWidth, deviceHeight },
        });
      },
      inputs: () => sent.filter(({ method }) => method.startsWith('Input.')),
    };
  };
  const pages = { first: page('1'), second: page('2') };
  let front = pages.first;
  const live = {
    id: ID,
    kind: 'browser',
    actor: { runId: 'run_1' },
    row: { state: 'taken_over' },
    watchers: new Set<() => void>(),
  };
  const debug = vi.fn();
  const view = createTakeoverView({
    clock,
    logger: { debug } as never,
    pages: takenPagesHere({
      clock,
      machine: {
        need: (id: string) => {
          if (id !== ID) throw new KodaError('computer.not_found');
          return live as never;
        },
      },
      pages: {
        active: () => ({ id: front.id }) as never,
        cdp: () => Promise.resolve(front.cdp as never),
      },
    }),
  });
  return {
    clock,
    ...pages,
    live,
    view,
    debug,
    show: (next: typeof front) => (front = next),
    done() {
      live.row.state = 'active';
      for (const wake of live.watchers) wake();
    },
  };
}
const open = (w: ReturnType<typeof world>, client: string) =>
  w.view.open(ID, client, new AbortController().signal);
const text = (value: string) => ({ kind: 'text' as const, text: value });

it('R4452: the first viewer gets the picture and the input, the second gets the time only', async () => {
  const w = world();
  const [one, two] = [open(w, 'one'), open(w, 'two')];
  const [first, second] = [one.next(), two.next()];
  await vi.waitFor(() => expect(w.first.sent.at(-1)?.method).toBe('Page.startScreencast'));
  w.first.paint('JPEG-1');
  expect((await first).value).toMatchObject({ items: [{ jpeg: 'JPEG-1', widthPx: 1_280 }] });
  expect((await second).value).toMatchObject({ items: [{ jpeg: null, widthPx: 1_280 }] });
  await expect(w.view.input(ID, 'two', 'input-1', text('x'))).rejects.toMatchObject({
    code: 'computer.not_taken_over',
  });
  // The first one leaves, and the take-over goes on with the other one.
  const after = two.next();
  await one.return(undefined);
  expect((await after).value).toMatchObject({ items: [{ jpeg: 'JPEG-1' }] });
  expect(w.live.row.state).toBe('taken_over');
  await w.view.input(ID, 'two', 'input-2', text('x'));
  expect(w.first.inputs()).toHaveLength(1);
});

it('L23 §5.8: an input scales to the page, goes once, and is in no log', async () => {
  const w = world();
  const stream = open(w, 'one');
  const first = stream.next();
  await vi.waitFor(() => expect(w.first.sent.at(-1)?.method).toBe('Page.startScreencast'));
  w.first.paint('JPEG', 2_560, 1_600);
  expect((await first).value).toMatchObject({ items: [{ widthPx: 1_280, heightPx: 800 }] });
  const down = {
    kind: 'mouse' as const,
    type: 'down' as const,
    x: 100,
    y: 50,
    button: 'left' as const,
    clickCount: 1,
    modifiers: ['shift' as const],
  };
  await w.view.input(ID, 'one', 'input-1', down);
  await w.view.input(ID, 'one', 'input-1', down);
  expect(w.first.inputs()).toMatchObject([
    { params: { x: 200, y: 100, type: 'mousePressed', modifiers: 8 } },
  ]);
  w.first.cdp.send.mockRejectedValueOnce(new Error('typed hunter2'));
  await w.view.input(ID, 'one', 'input-2', text('hunter2'));
  expect(JSON.stringify(w.debug.mock.calls)).not.toContain('hunter2');
});

it('L23 §5.8: the picture follows the page that is in front, such as a sign-in window', async () => {
  const w = world();
  const stream = open(w, 'one');
  const first = stream.next();
  await vi.waitFor(() => expect(w.first.sent.at(-1)?.method).toBe('Page.startScreencast'));
  w.first.paint('A');
  await first;
  w.show(w.second);
  const next = stream.next();
  w.clock.advance(500);
  await vi.waitFor(() => expect(w.second.sent.at(-1)?.method).toBe('Page.startScreencast'));
  expect(w.first.sent.at(-1)?.method).toBe('Page.stopScreencast');
  // A late picture of the old page does not show.
  w.first.paint('old');
  w.second.paint('B');
  expect((await next).value).toMatchObject({ items: [{ jpeg: 'B' }] });
});

it('L23 AC 9: the view ends with the take-over, and neither view nor input starts without one', async () => {
  const w = world();
  const stream = open(w, 'one');
  const first = stream.next();
  await vi.waitFor(() => expect(w.first.sent.at(-1)?.method).toBe('Page.startScreencast'));
  w.done();
  expect((await first).value).toEqual({ type: 'end', reason: 'completed' });
  expect(await stream.next()).toEqual({ value: undefined, done: true });
  await vi.waitFor(() => expect(w.first.sent.at(-1)?.method).toBe('Page.stopScreencast'));
  expect(() => open(w, 'one')).toThrow(
    expect.objectContaining({ code: 'computer.not_taken_over' }),
  );
  await expect(w.view.input(ID, 'one', 'input-1', text('x'))).rejects.toMatchObject({
    code: 'computer.not_taken_over',
  });
  expect(() => w.view.open('cus_none', 'one', new AbortController().signal)).toThrow(
    expect.objectContaining({ code: 'computer.not_found' }),
  );
});
