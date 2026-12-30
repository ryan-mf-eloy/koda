import type { ElementHandle } from 'playwright-core';
import * as z from 'zod';
import { KodaError } from '../../kernel';
import { pageFailed } from '../browser/errors';
import type { Inserted } from './in-page-act';
import type { Written } from './in-page-write';
import { askElement } from './isolated';
import type { Target } from './target';

const Result: z.ZodType<Written> = z.union([
  z.object({ done: z.literal(true), characters: z.int().min(0) }),
  z.object({ done: z.literal(false), why: z.literal('partial'), left: z.boolean() }),
  z.object({
    done: z.literal(false),
    why: z.enum(['gone', 'origin', 'kind', 'hidden', 'frozen', 'refused']),
  }),
]);

const Insertion: z.ZodType<Inserted> = z.union([
  z.object({ done: z.literal(true) }),
  z.object({ done: z.literal(false), why: z.enum(['gone', 'refused']) }),
]);

const invalid = (detail: string) => new KodaError('tool.invalid_input', { detail });
const refusal = (written: Exclude<Written, { done: true }>): KodaError => {
  const { why } = written;
  if (why === 'partial')
    return invalid(
      `This field does not take the whole value, so it is not filled. ${
        written.left
          ? 'A part of it is still in the page, because the page did not let it go.'
          : 'No part of it is in the page.'
      } Call browser_take_over, so that the person fills it.`,
    );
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
  if (!written.done) throw refusal(written);
  return written.characters;
}

/** Puts text into a field, or into an editor, which has no value of its own. */
export async function typeText(
  target: Target,
  again: () => Promise<Target>,
  text: string,
): Promise<number> {
  if (!target.reading.editor) return writeText((await again()).handle, text);
  const inserted = await askElement((await again()).handle, 'insert', Insertion, { text });
  if (!inserted.done) throw refusal({ done: false, why: inserted.why });
  return text.length;
}
