import type { BrowserContext, Dialog, Frame, Page } from 'playwright-core';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import { originOf } from '../facts/domain';
import type { MaskOf } from '../session/browser';
import { askFrame, coveredIn } from './isolated';
import { STEP_MS } from './limits';
import { addressOf } from './target';
import { hideValues, holdsValue, seekerOf, type HiddenValue } from './value-text';

/** What the tools remember of one page. Nothing of it is stored. */
export interface PageMemory {
  /** The number of its last snapshot. 0: no reference of this page is good. */
  snapshot: number;
  refs: ReadonlyMap<string, { role: string; name: string }>;
  /** What the page asked in a window of the browser, until the model reads it. */
  dialogs: { type: string; message: string }[];
  /** The page shows the site on which it got a value of the vault (L23 §5.9). */
  filled(): boolean;
  /**
   * A tab of this browser ever got a value. Another tab of the site can show it too, and the browser
   * puts it back into its field when the site returns.
   */
  knows(): boolean;
  fill(entry: { field: string; value: string; frame: Frame; scopeId: string }): void;
  /** The person has the page. A dialog and the choice of a file are theirs then. */
  person(has: boolean): void;
  /** Whether a file of the page holds a value of the vault. */
  holds(bytes: Uint8Array): boolean;
  /**
   * Asks what the fields hold by now. Call it before a text of the page is shown. False when a
   * document that can show a value did not answer.
   */
  refresh(): Promise<boolean>;
  /** The values of fields and the parts of a value that stand alone, after `refresh`. */
  shown(): { fields: string[]; pieces: string[] };
  /** Puts `[filled:<field>]` in the place of each value of the vault. */
  scrub(text: string): string;
  /** `scrub` and then the cut, so that the cut parts no value. `whole` is false for a cut text. */
  clip(text: string, max: number, whole?: boolean): string;
}

/** A page can open as many windows as it likes. */
const MAX_DIALOGS = 5;
const DIALOG_CHARS = 500;
/** What a field holds after a change. A shorter rest is in every text by chance. */
const MIN_REST = 4;
/** A frame that never answers, such as one that loads for ever, holds nobody up for long. */
const OTHERS_MS = 1_000;

const Values = z.object({
  fields: z.array(z.object({ hide: z.string(), value: z.string() })),
  pieces: z.array(z.string()),
});

export interface PageMemories {
  of(page: Page): PageMemory;
  /** The number of the next snapshot. No two of this Core have the same one. */
  next(): number;
  maskOf: MaskOf;
}

interface Fill extends HiddenValue {
  value: string;
  scopeId: string;
  page: Page;
  /** The site whose document got it, and the site of the page around that. */
  origin: string | null;
  top: string | null;
  released: boolean;
}

export function createPageMemories(release: (scopeId: string) => void): PageMemories {
  const pages = new WeakMap<Page, PageMemory & { holders(): Frame[] }>();
  const browsers = new WeakMap<BrowserContext, Fill[]>();
  let count = 0;

  /** The values that the tabs of one browser got. They go with the browser. */
  function fillsOf(context: BrowserContext): Fill[] {
    const known = browsers.get(context);
    if (known) return known;
    const fills: Fill[] = [];
    browsers.set(context, fills);
    context.on('close', () => (fills.length = 0));
    return fills;
  }

  function create(page: Page) {
    const fills = fillsOf(page.context());
    /** What the fields of each frame hold now. A frame that does not answer keeps what it had. */
    const now = new Map<Frame, z.infer<typeof Values>>();
    /** What is left of a value that was changed in its field. */
    let changed: HiddenValue[] = [];
    const hidden = () => [...fills, ...changed];
    let person = false;
    const waiting = new Set<Dialog>();
    // With a listener the browser opens no window of the system, and no file is chosen.
    const noChooser = () => undefined;
    const close = (dialog: Dialog) => void dialog.dismiss().catch(() => undefined);
    const originIn = (frame: Frame) => originOf(addressOf(frame));
    const own = () => fills.filter((fill) => fill.page === page);
    /** Outside this page the redactor has to know the value no more. */
    const leave = (top: string | null) => {
      now.clear();
      changed = [];
      for (const fill of own()) {
        if (fill.released || (top !== null && fill.top === top)) continue;
        fill.released = true;
        release(fill.scopeId);
      }
    };
    const memory: PageMemory & { holders(): Frame[] } = {
      snapshot: 0,
      refs: new Map(),
      dialogs: [],
      filled: () => own().some(({ top }) => top === originOf(page.url())),
      knows: () => fills.length > 0,
      holds(bytes) {
        const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return fills.some(({ seeker }) => holdsValue(file, seeker));
      },
      holders: () =>
        page.frames().filter((one) => fills.some((fill) => fill.origin === originIn(one))),
      fill({ field, value, frame, scopeId }) {
        fills.push({
          label: `filled:${field}`,
          value,
          seeker: seekerOf(value),
          scopeId,
          origin: originIn(frame),
          top: originOf(page.url()),
          page,
          released: false,
        });
      },
      async refresh() {
        const frames = page.frames();
        for (const frame of now.keys()) if (!frames.includes(frame)) now.delete(frame);
        const answered = await Promise.all(
          frames.map(async (frame) => {
            // A value goes to no document of another site, not even to the part that no page reads.
            const theirs = fills.filter((fill) => fill.origin === originIn(frame));
            const known = theirs.length > 0 ? theirs.map(({ value }) => value) : null;
            const answer = await askFrame(frame, 'values', Values, {
              input: { known },
              timeout: known ? STEP_MS : OTHERS_MS,
            }).catch(() => null);
            if (answer) now.set(frame, answer);
            return answer !== null || known === null || frame.isDetached();
          }),
        );
        changed = [...now.values()]
          .flatMap(({ fields }) => fields)
          .filter(({ hide, value }) => hide !== 'hidden' && value.length >= MIN_REST)
          .map(({ hide, value }) => ({ label: hide, seeker: seekerOf(value) }));
        return !answered.includes(false);
      },
      shown: () => ({
        fields: [...now.values()].flatMap(({ fields }) => fields.map(({ value }) => value)),
        pieces: [...now.values()].flatMap(({ pieces }) => pieces),
      }),
      scrub: (text) => hideValues(text, hidden()),
      clip(text, max, whole = true) {
        const longest = Math.max(0, ...hidden().map(({ seeker }) => seeker.size));
        const shown = memory.scrub(text);
        // Whoever cut the text can have left the beginning of a value at its end.
        const sure = whole ? shown.length : Math.max(0, shown.length - 8 * longest);
        return shown.slice(0, Math.min(sure, max));
      },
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
      now.delete(frame);
      if (frame !== page.mainFrame()) return;
      memory.snapshot = 0;
      leave(originOf(page.url()));
    });
    page.on('close', () => leave(null));
    page.on('filechooser', noChooser);
    page.on('dialog', (dialog) => {
      if (person) return void waiting.add(dialog);
      // The model leaves the page. That it loses what it typed is no question for anybody.
      if (dialog.type() === 'beforeunload') return void dialog.accept().catch(() => undefined);
      if (memory.dialogs.length < MAX_DIALOGS)
        memory.dialogs.push({
          type: dialog.type(),
          message: memory.clip(dialog.message(), DIALOG_CHARS),
        });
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
    async maskOf(_runId, page) {
      const memory = pages.get(page);
      if (!memory?.knows()) return [];
      // Without the answer nobody knows what the picture shows, so there is none.
      if (!(await memory.refresh())) throw new KodaError('computer.capture_timeout');
      return memory.holders().map(coveredIn);
    },
  };
}
