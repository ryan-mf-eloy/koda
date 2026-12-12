import { normalize } from '@koda/contracts/lib/fuzzy';
import { tokensOf } from './query-text';

/**
 * The snippet of a message hit (L25 §5.1 rule 4): about 120 characters of the body around the
 * first match, with the `[start, end)` ranges of every query token prefix inside it. Matching is
 * on the folded text (accents stripped, lower case, as the FTS tokenizer folds), mapped back to
 * the original characters so the ranges index into the snippet as shown. Pure.
 */

export const SNIPPET_CHARS = 120;
const MAX_RANGES = 32;

interface Folded {
  text: string;
  /** Original index of each folded character. */
  origin: number[];
}

function fold(text: string): Folded {
  let out = '';
  const origin: number[] = [];
  let index = 0;
  for (const char of text) {
    const folded = normalize(char);
    for (let i = 0; i < folded.length; i += 1) origin.push(index);
    out += folded;
    index += char.length;
  }
  return { text: out, origin };
}

const isWordChar = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

/** Starts of `token` in `folded` that begin a word (FTS prefix semantics). */
function wordStarts(folded: string, token: string): number[] {
  const out: number[] = [];
  for (let at = folded.indexOf(token); at >= 0; at = folded.indexOf(token, at + 1)) {
    if (!isWordChar(folded[at - 1])) out.push(at);
  }
  return out;
}

export function snippetOf(
  body: string,
  query: string,
): { snippet: string; ranges: [number, number][] } {
  const tokens = tokensOf(query);
  const folded = fold(body);
  const matches = tokens
    .flatMap((token) => wordStarts(folded.text, token).map((at) => ({ at, length: token.length })))
    .sort((a, b) => a.at - b.at);
  const first = matches[0];
  const anchor = first ? (folded.origin[first.at] ?? 0) : 0;
  const side = Math.floor((SNIPPET_CHARS - (first?.length ?? 0)) / 2);
  let start = Math.max(0, anchor - side);
  const end = Math.min(body.length, start + SNIPPET_CHARS);
  start = Math.max(0, end - SNIPPET_CHARS);
  const snippet = body.slice(start, end);
  const ranges: [number, number][] = [];
  for (const match of matches) {
    if (ranges.length >= MAX_RANGES) break;
    const from = folded.origin[match.at];
    const lastChar = folded.origin[match.at + match.length - 1];
    if (from === undefined || lastChar === undefined) continue;
    const to = lastChar + ((body.codePointAt(lastChar) ?? 0) > 0xffff ? 2 : 1);
    if (from < start || to > end) continue;
    const range: [number, number] = [from - start, to - start];
    const previous = ranges.at(-1);
    if (previous && range[0] < previous[1]) continue;
    ranges.push(range);
  }
  return { snippet, ranges };
}
