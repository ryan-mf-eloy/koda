import type { ElementHandle } from 'playwright-core';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import { pageFailed } from '../browser/errors';
import { keysTo } from './guard';
import type { Written } from './in-page-act';
import { askElement } from './isolated';
import type { Target } from './target';

const Result: z.ZodType<Written> = z.discriminatedUnion('done', [
  z.object({ done: z.literal(true), characters: z.int().min(0) }),
  z.object({
    done: z.literal(false),
    why: z.enum(['gone', 'origin', 'kind', 'hidden', 'frozen', 'refused']),
  }),
]);

const invalid = (detail: string) => new KodaError('tool.invalid_input', { detail });
const refusal = (why: Exclude<Written, { done: true }>['why']): KodaError => {
  if (why === 'gone') return new KodaError('browser.stale_ref');
  if (why === 'origin') return new KodaError('browser.credential_origin_mismatch');
  if (why === 'hidden') return pageFailed('timeout');
  if (why === 'frozen') return invalid('This field is disabled or cannot be changed.');
  if (why === 'refused') return invalid('This field does not take such a text.');
  return invalid('This is no text field.');
};

/**
 * Puts text into a field without the keyboard (R5181). `secret` is for a value of the vault: the
 * origin that was checked, and the part of the entry. Returns how many characters the field took.
 */
export async function writeText(
  handle: ElementHandle<unknown>,
  text: string,
  secret: { origin: string; field: string } | null = null,
): Promise<number> {
  const { origin = null, field = null } = secret ?? {};
  const written = await askElement(handle, 'write', Result, { text, origin, field });
  if (!written.done) throw refusal(written.why);
  return written.characters;
}

/** Puts text into a field, or into an editor, which only knows real typing. */
export async function typeText(
  target: Target,
  again: () => Promise<Target>,
  text: string,
): Promise<number> {
  if (!target.reading.editor) return writeText((await again()).handle, text);
  const { keyboard } = target.frame.page();
  await keysTo(target, again, { take: true, select: true }, () =>
    text === '' ? keyboard.press('Delete') : keyboard.insertText(text),
  );
  return text.length;
}
