import type { Dialog, Frame, Locator, Page } from 'playwright-core';
import { originOf } from '../facts/domain';
import type { MaskOf } from '../session/browser';

/** What the tools remember of one page. Nothing of it is stored. */
export interface PageMemory {
  /** The number of its last snapshot. 0: no reference of this page is good. */
  snapshot: number;
  refs: ReadonlyMap<string, { role: string; name: string }>;
  /** What the page asked in a window of the browser, until the model reads it. */
  dialogs: { type: string; message: string }[];
  /** A value of the vault is in the page (L23 §5.9). */
  filled(): boolean;
  fill(entry: { field: string; value: string; frame: Frame; scopeId: string }): void;
  /** The person has the page. A dialog and the choice of a file are theirs then. */
  person(has: boolean): void;
  /** Whether a file of the page holds a value of the vault. */
  holds(bytes: Uint8Array): boolean;
  /** Puts `[filled:<field>]` in the place of each value of the vault. */
  scrub(text: string): string;
}

const FIELDS = 'input:not([type=button]):not([type=submit]):not([type=image]),textarea';
/** A page can open as many windows as it likes. */
const MAX_DIALOGS = 5;

/** The value as it stands in a page, in an address and in quotes. */
function forms(value: string): string[] {
  const quoted = JSON.stringify(value).slice(1, -1);
  const escaped = value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
  const address = encodeURIComponent(value);
  const all = [value, value.replace(/\s+/g, ' ').trim(), quoted, escaped, address];
  all.push(address.replaceAll('%20', '+'), encodeURI(value));
  return [...new Set(all)].filter((form) => form !== '').sort((a, b) => b.length - a.length);
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function pattern(value: string): RegExp {
  const any = forms(value).map(literal).join('|');
  // A value of one or two characters is in every word. Only the whole word is the value.
  return value.length < 4
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, 'giu')
    : new RegExp(any, 'giu');
}

export interface PageMemories {
  of(page: Page): PageMemory;
  /** The number of the next snapshot. No two of this Core have the same one. */
  next(): number;
  maskOf: MaskOf;
}

export function createPageMemories(release: (scopeId: string) => void): PageMemories {
  const pages = new WeakMap<Page, PageMemory & { masks: Set<Frame> }>();
  let count = 0;

  function create(page: Page) {
    let fills: { field: string; value: string; scopeId: string; pattern: RegExp }[] = [];
    let origin: string | null = null;
    let person = false;
    const waiting = new Set<Dialog>();
    // With a listener the browser opens no window of the system, and no file is chosen.
    const noChooser = () => undefined;
    const close = (dialog: Dialog) => void dialog.dismiss().catch(() => undefined);
    const clear = () => {
      for (const { scopeId } of fills) release(scopeId);
      fills = [];
      origin = null;
    };
    const memory: PageMemory & { masks: Set<Frame> } = {
      snapshot: 0,
      refs: new Map(),
      dialogs: [],
      masks: new Set(),
      filled: () => fills.length > 0,
      holds(bytes) {
        const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        // A short value is in every file by chance.
        const long = fills.filter(({ value }) => value.length >= 6);
        return long.some(({ value }) =>
          forms(value).some((form) => file.includes(form) || file.includes(form, 0, 'utf16le')),
        );
      },
      fill({ field, value, frame, scopeId }) {
        origin = originOf(page.url());
        memory.masks.add(frame);
        fills.push({ field, value, scopeId, pattern: pattern(value) });
      },
      scrub: (text) =>
        fills.reduce((shown, fill) => shown.replace(fill.pattern, `[filled:${fill.field}]`), text),
      person(has) {
        if (has === person) return;
        person = has;
        if (has) page.off('filechooser', noChooser);
        else page.on('filechooser', noChooser);
        if (has) return;
        waiting.forEach(close);
        waiting.clear();
      },
    };
    page.on('framenavigated', (frame) => {
      if (frame !== page.mainFrame()) return;
      memory.snapshot = 0;
      if (fills.length > 0 && originOf(page.url()) !== origin) clear();
    });
    // A move inside the document keeps the fields, so the picture still has to cover them.
    page.on('domcontentloaded', () => memory.masks.clear());
    page.on('close', clear);
    page.on('filechooser', noChooser);
    page.on('dialog', (dialog) => {
      if (person) return void waiting.add(dialog);
      // The model leaves the page. That it loses what it typed is no question for anybody.
      if (dialog.type() === 'beforeunload') return void dialog.accept().catch(() => undefined);
      if (memory.dialogs.length < MAX_DIALOGS)
        memory.dialogs.push({ type: dialog.type(), message: dialog.message().slice(0, 500) });
      // Nobody but the person says yes in the name of the person.
      close(dialog);
    });
    pages.set(page, memory);
    return memory;
  }

  const of = (page: Page) => pages.get(page) ?? create(page);
  return {
    of,
    next: () => (count += 1),
    maskOf(_runId, page): Locator[] {
      const frames = [...(pages.get(page)?.masks ?? [])].filter((frame) => !frame.isDetached());
      return frames.map((frame) => frame.locator(FIELDS));
    },
  };
}
