import * as z from 'zod';
import type { ElementHandle } from 'playwright-core';
import { KodaError } from '../../kernel';
import type { ToolClass } from '@koda/contracts/entities/tool';
import type { AnyToolSpec } from '../../tools';
import { RefSchema } from './view';
import type { Dom } from './in-page';
import { scrollTool } from './browser-scroll';
import { copies, moves, pageChord } from './keys';
import { STEP_MS } from './limits';
import { computerTool, type Env } from './operation';
import { elementPlan, refPlan } from './pages';
import { focused, type Target } from './target';

const ACTS: readonly ToolClass[] = ['computer', 'send', 'spend', 'publish', 'delete'];
/** The element was free a moment before. */
const NOW_MS = 1_500;
const POPUP_MS = 300;

const invalid = (detail: string) => new KodaError('tool.invalid_input', { detail });
const words = ({ facts }: Target) => (facts.name === '' ? `the ${facts.role}` : `"${facts.name}"`);

function noFile({ facts }: Target) {
  if (facts.type === 'file')
    throw invalid('This is a file field. Use browser_upload with a file of this conversation.');
}

const click = (env: Env) =>
  computerTool(env, {
    name: 'browser_click',
    kind: 'browser',
    description:
      'Clicks the element with this ref. The person may be asked first. If the element changed after the question, nothing is clicked and you get the page as it is now.',
    input: z.strictObject({ ref: RefSchema }),
    listed: ACTS,
    plan: ({ ref }, ctx) =>
      refPlan(env, ctx, ref, {
        source: 'browser_click',
        class: 'pointer',
        name: 'click',
        params: { ref },
        intent: 'click',
        refuse: noFile,
        async act(target, again) {
          // Scrolls to it and waits until it is free. Only then the last look.
          await target.handle.click({ trial: true, timeout: STEP_MS });
          const { handle } = await again();
          // A new tab says that it exists only after the click.
          const page = target.frame.page();
          let opened = false;
          const seen = () => (opened = true);
          page.once('popup', seen);
          await handle.click({ timeout: NOW_MS }).finally(() => page.off('popup', seen));
          if (!opened)
            await page.waitForEvent('popup', { timeout: POPUP_MS }).catch(() => undefined);
          return `Clicked ${words(target)}.`;
        },
      }),
  });

const hover = (env: Env) =>
  computerTool(env, {
    name: 'browser_hover',
    kind: 'browser',
    description: 'Moves the pointer over the element with this ref, for menus and hints.',
    input: z.strictObject({ ref: RefSchema }),
    listed: ['computer'],
    plan: ({ ref }, ctx) =>
      refPlan(env, ctx, ref, {
        source: 'browser_hover',
        class: 'pointer',
        name: 'hover',
        params: { ref },
        intent: 'none',
        classified: false,
        async act(target, again) {
          await (await again()).handle.hover({ timeout: STEP_MS });
          return `The pointer is over ${words(target)}.`;
        },
      }),
  });

const isFrozen = (el: Dom) => el.matches(':disabled,[readonly],[aria-disabled=true]');

const type = (env: Env) =>
  computerTool(env, {
    name: 'browser_type',
    kind: 'browser',
    description:
      'Puts text into the field with this ref, in the place of what is there. submit presses Enter after it. Never type a password or a code: use browser_fill_secret, or browser_take_over.',
    input: z.strictObject({
      ref: RefSchema,
      text: z.string().max(20_000),
      submit: z.boolean().default(false),
    }),
    listed: ACTS,
    async plan({ ref, text, submit }, ctx) {
      if (text.includes('secret://'))
        throw new KodaError('tool.secret_ref_not_accepted', {
          detail: 'browser_type does not accept a secret reference. Use browser_fill_secret.',
        });
      return refPlan(env, ctx, ref, {
        source: 'browser_type',
        class: 'keyboard',
        name: 'type',
        params: { ref, characters: text.length, submit },
        intent: submit ? 'enter' : 'none',
        refuse: noFile,
        async act(_target, again) {
          const { handle } = await again();
          if (await (handle as unknown as ElementHandle<Dom>).evaluate(isFrozen as never))
            throw invalid('This field is disabled or cannot be changed.');
          await handle.fill(text, { timeout: STEP_MS });
          if (!submit) return `Typed ${String(text.length)} characters.`;
          // The page may have changed the form while the text went in.
          const now = await again();
          await now.handle.press('Enter', { timeout: STEP_MS });
          return `Typed ${String(text.length)} characters and pressed Enter.`;
        },
      });
    },
  });

const press = (env: Env) =>
  computerTool(env, {
    name: 'browser_press',
    kind: 'browser',
    description:
      'Presses one key or one chord in the page, such as Enter, Tab, Escape, ArrowDown or Control+A. It goes to the element that has the focus.',
    input: z.strictObject({
      keys: z
        .string()
        .min(1)
        .max(60)
        .refine((keys) => pageChord(keys) !== null, 'One key or one chord, such as Control+A.'),
    }),
    listed: ACTS,
    target: ({ keys }) => keys,
    async plan({ keys }, ctx) {
      const chord = pageChord(keys);
      if (!chord) throw invalid('Give one key or one chord, such as Control+A.');
      const intent =
        chord.key === 'Enter' ? 'enter' : /^(?:Space| )$/.test(chord.key) ? 'click' : 'none';
      const plan = await elementPlan(env, ctx, (page, memory) => focused(page, memory, intent), {
        source: 'browser_press',
        class: 'keyboard',
        name: 'press',
        params: { characters: keys.length },
        intent,
        classified: !moves(chord),
        refuse(_target, memory) {
          if (memory.filled() && copies(chord)) throw new KodaError('browser.filled_page_copy');
        },
        async act(_target, again) {
          const { frame } = await again();
          await frame.page().keyboard.press(chord.press);
          return `Pressed ${chord.press}.`;
        },
      });
      return {
        ...plan,
        target: `${chord.press} · ${plan.target}`,
        binding: [chord.press, plan.binding],
      };
    },
  });

/** The texts of the options with these values or names. A choice can start an action. */
function optionTexts(el: Dom, values: string[]): string[] {
  return Array.from(el.querySelectorAll('option'))
    .map((option) => [(option.textContent ?? '').trim(), String(option.value ?? '')])
    .filter((texts) => texts.some((text) => values.includes(text)))
    .flat();
}

const select = (env: Env) =>
  computerTool(env, {
    name: 'browser_select',
    kind: 'browser',
    description: 'Chooses options of the list with this ref, by their text or their value.',
    input: z.strictObject({ ref: RefSchema, values: z.array(z.string().max(500)).min(1).max(50) }),
    listed: ACTS,
    async plan({ ref, values }, ctx) {
      let chosen: string[] = [];
      const plan = await refPlan(env, ctx, ref, {
        source: 'browser_select',
        class: 'pointer',
        name: 'select',
        params: { ref, count: values.length },
        intent: 'none',
        refuse({ reading }, memory) {
          if (reading.tag !== 'select') throw invalid('This is no list. Click it and its option.');
          if (memory.filled() && reading.secret) throw new KodaError('browser.filled_page_copy');
        },
        texts: () => [...values, ...chosen],
        async act(_target, again) {
          const { handle } = await again();
          await handle.selectOption(values, { timeout: STEP_MS });
          return `Chose ${String(values.length)} option(s).`;
        },
        async prepare({ handle }) {
          chosen = await handle.evaluate(optionTexts as never, values as never);
        },
      });
      return {
        ...plan,
        target: `${values.join(', ').slice(0, 200)} · ${plan.target}`,
        binding: [values, chosen, plan.binding],
      };
    },
  });

/** The tools that touch a page with the pointer or the keyboard. */
export const actTools = (env: Env): AnyToolSpec[] => [
  click(env),
  hover(env),
  type(env),
  press(env),
  select(env),
  scrollTool(env),
];
