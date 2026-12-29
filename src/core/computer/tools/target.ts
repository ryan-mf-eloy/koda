import type { ElementHandle, Frame, Page } from 'playwright-core';
import { KodaError } from '../../kernel';
import { grantDomain, originOf } from '../facts/domain';
import type { TargetFacts } from '../facts/target';
import { focusedElement, readElement, type Dom, type ElementReading } from './in-page';
import type { PageMemory } from './page-memory';

/** An element of the page that an action is about to touch. */
export interface Target {
  handle: ElementHandle<unknown>;
  frame: Frame;
  facts: TargetFacts;
  reading: ElementReading;
}

const REF = /^s(\d{1,9})((?:f\d{1,6})?e\d{1,9})$/;
/** The reference is there or it is not. */
const FIND_MS = 1_500;

const stale = () => new KodaError('browser.stale_ref');

/** A document without an address of its own belongs to the one that made it. */
export function addressOf(frame: Frame): string {
  for (let at: Frame | null = frame; at; at = at.parentFrame()) {
    if (originOf(at.url()) !== null) return at.url();
  }
  return frame.url();
}

export const domainOf = (address: string) => grantDomain(address) ?? undefined;

/** `intent` says whether the action sends the form of the element: a click on its button, or Enter. */
export type Intent = 'click' | 'enter' | 'none';

async function read(
  handle: ElementHandle<unknown>,
  memory: PageMemory,
  role: string,
  intent: Intent,
): Promise<Target> {
  const frame = await handle.ownerFrame();
  if (!frame) throw stale();
  const reading = await (handle as unknown as ElementHandle<Dom>)
    .evaluate(readElement as never)
    .then((value) => value as ElementReading);
  const [name = '', ...texts] = reading.texts.map((text) => memory.scrub(text));
  const sends = intent === 'enter' ? reading.tag !== 'textarea' : reading.submits;
  const { form } = reading;
  return {
    handle,
    frame,
    reading,
    facts: {
      role: role === '' || role === 'generic' ? reading.tag : role,
      name,
      texts,
      type: reading.type,
      form:
        intent !== 'none' && sends && form ? { ...form, button: memory.scrub(form.button) } : null,
      frameUrl: addressOf(frame),
    },
  };
}

/** The element of a reference of the last snapshot of this page (R4450). */
export async function byRef(
  page: Page,
  memory: PageMemory,
  ref: string,
  intent: Intent,
): Promise<Target> {
  const [, snapshot, own] = REF.exec(ref) ?? [];
  const known = own === undefined ? undefined : memory.refs.get(own);
  if (!known || memory.snapshot === 0 || Number(snapshot) !== memory.snapshot) throw stale();
  const handle = await page
    .locator(`aria-ref=${String(own)}`)
    .elementHandle({ timeout: FIND_MS })
    .catch(() => null);
  if (!handle) throw stale();
  return read(handle, memory, known.role, intent);
}

/** The element that gets a key now. */
export async function focused(page: Page, memory: PageMemory, intent: Intent): Promise<Target> {
  let frame: Frame = page.mainFrame();
  for (let depth = 0; depth < 32; depth += 1) {
    const found = await frame.evaluateHandle(focusedElement);
    const handle = found.asElement();
    if (!handle) throw stale();
    const inner = await handle.contentFrame();
    if (!inner) return read(handle, memory, '', intent);
    frame = inner;
  }
  throw stale();
}
