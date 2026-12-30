import type { ElementHandle, Frame } from 'playwright-core';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import { askElement, askFrame } from './isolated';
import { STEP_MS } from './limits';
import type { Target } from './target';

/** A frame that does not answer in this time does not listen to a click either. */
const ANSWER_MS = 1_000;
/** Longer than any action, for a document that nobody could tell of the end. */
const GUARD_MS = 4 * STEP_MS;

const Armed = z.object({ armed: z.literal(true) });
const Caught = z.object({ caught: z.boolean() });
const Holds = z.object({ holds: z.boolean() });

const stale = () => new KodaError('browser.stale_ref');

/**
 * Work that sends an event of the pointer or of the keyboard into the page (R5182). Every document of
 * the page except the one that was judged refuses such events meanwhile. When one of them had to,
 * the action went to the wrong place and did nothing there, so the answer is `browser.stale_ref`.
 */
export async function guarded<T>(
  frame: Frame,
  /** `only` lets the keyboard reach one element of the judged document. */
  work: (only: (handle: ElementHandle<unknown>) => Promise<void>) => Promise<T>,
): Promise<T> {
  const page = frame.page();
  const others = page.frames().filter((one) => one !== frame);
  const armed = new Set<Frame>();
  const arm = (one: Frame) =>
    askFrame(one, 'guard', Armed, { input: { ms: GUARD_MS }, timeout: ANSWER_MS }).then(
      () => void armed.add(one),
      () => undefined,
    );
  const disarm = (one: Frame) =>
    askFrame(one, 'unguard', Caught, { timeout: ANSWER_MS }).then(
      ({ caught }) => caught,
      () => false,
    );
  // A frame that comes meanwhile listens as soon as it has a document.
  const late: Promise<void>[] = [];
  const comes = (one: Frame) => void (one !== frame && late.push(arm(one)));
  page.on('framenavigated', comes);
  await Promise.all(others.map(arm));
  const result = await work(async (handle) => {
    await askElement(handle, 'guard', Armed, { ms: GUARD_MS });
    armed.add(frame);
  }).then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );
  page.off('framenavigated', comes);
  await Promise.all(late);
  const caught = await Promise.all([...armed].map(disarm));
  if (caught.includes(true)) throw stale();
  if ('error' in result) throw result.error;
  return result.value;
}

/** Sends keys to the element that was judged, or to nobody. `take` gives it the focus first. */
export async function keysTo(
  { frame }: Target,
  again: () => Promise<Target>,
  options: { take: boolean; select?: boolean },
  send: () => Promise<void>,
): Promise<void> {
  await guarded(frame, async (only) => {
    const now = await again();
    if (now.frame !== frame) throw stale();
    await only(now.handle);
    const input = { take: options.take, select: options.select ?? false };
    const { holds } = await askElement(now.handle, 'focus', Holds, input);
    if (!holds) throw stale();
    await send();
  });
}
