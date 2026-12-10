/** What a mention needs from an agent. */
export interface MentionTarget {
  id: string;
  name: string;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `@Name` at the start or after whitespace or an opening bracket, ending at a word boundary. */
function mentionPattern(targets: MentionTarget[]): RegExp | null {
  if (targets.length === 0) return null;
  const names = [...targets]
    .sort((a, b) => b.name.length - a.name.length)
    .map((target) => escapeRegExp(target.name))
    .join('|');
  return new RegExp(`(^|[\\s(])@(${names})(?![\\w-])`, 'gi');
}

const byName = <T extends MentionTarget>(targets: T[], name: string): T | undefined =>
  targets.find((target) => target.name.toLowerCase() === name.toLowerCase());

/** Agents mentioned in a message, in the order they first appear. */
export function mentionedAgents<T extends MentionTarget>(text: string, targets: T[]): T[] {
  const pattern = mentionPattern(targets);
  if (!pattern) return [];
  const found: T[] = [];
  for (const match of text.matchAll(pattern)) {
    const target = byName(targets, match[2] ?? '');
    if (target && !found.includes(target)) found.push(target);
  }
  return found;
}

/** Link target the markdown renderer turns into a mention chip. */
export const MENTION_HREF = '#mention:';

/**
 * Turns `@nova` into a markdown link `[@Nova](#mention:nova)` so the renderer can draw a mention,
 * leaving code spans and fenced code untouched.
 */
export function linkMentions(markdown: string, targets: MentionTarget[]): string {
  const pattern = mentionPattern(targets);
  if (!pattern || !markdown.includes('@')) return markdown;
  // Odd parts are code: fenced blocks or inline spans.
  return markdown
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part.replace(pattern, (whole, lead: string, name: string) => {
            const target = byName(targets, name);
            return target ? `${lead}[@${target.name}](${MENTION_HREF}${target.id})` : whole;
          }),
    )
    .join('');
}

/** The agent id in a mention link, or undefined for any other link. */
export function mentionId(href: string | undefined): string | undefined {
  return href?.startsWith(MENTION_HREF) ? href.slice(MENTION_HREF.length) : undefined;
}

/** Where a recognised `@Name` sits in plain text: `start` is the `@`, `end` is past the name. */
export interface MentionRange<T extends MentionTarget = MentionTarget> {
  start: number;
  end: number;
  target: T;
}

/** Every recognised mention in plain text, in order. */
export function mentionRanges<T extends MentionTarget>(
  text: string,
  targets: T[],
): MentionRange<T>[] {
  const pattern = mentionPattern(targets);
  if (!pattern || !text.includes('@')) return [];
  const ranges: MentionRange<T>[] = [];
  for (const match of text.matchAll(pattern)) {
    const target = byName(targets, match[2] ?? '');
    if (!target) continue;
    const start = (match.index ?? 0) + (match[1]?.length ?? 0);
    ranges.push({ start, end: start + 1 + (match[2]?.length ?? 0), target });
  }
  return ranges;
}

/** Plain text cut into text runs and mentions, for inline rendering. */
export type MentionSegment<T extends MentionTarget = MentionTarget> =
  { kind: 'text'; text: string } | { kind: 'mention'; text: string; target: T };

export function splitMentions<T extends MentionTarget>(
  text: string,
  targets: T[],
): MentionSegment<T>[] {
  const segments: MentionSegment<T>[] = [];
  let at = 0;
  for (const range of mentionRanges(text, targets)) {
    if (range.start > at) segments.push({ kind: 'text', text: text.slice(at, range.start) });
    segments.push({
      kind: 'mention',
      text: text.slice(range.start, range.end),
      target: range.target,
    });
    at = range.end;
  }
  if (at < text.length) segments.push({ kind: 'text', text: text.slice(at) });
  return segments;
}

/**
 * Backspace right after a mention (or Delete right before one) removes the whole `@Name`.
 * Returns the new text and caret, or null when the key should act normally.
 */
export function deleteMention(
  text: string,
  caret: number,
  key: 'Backspace' | 'Delete',
  targets: MentionTarget[],
): { text: string; caret: number } | null {
  const range = mentionRanges(text, targets).find((r) =>
    key === 'Backspace' ? r.end === caret : r.start === caret,
  );
  if (!range) return null;
  return { text: text.slice(0, range.start) + text.slice(range.end), caret: range.start };
}

/** Rewrites recognised mentions with the agent's own casing (`@nova` → `@Nova`); same length. */
export function canonicalMentions(text: string, targets: MentionTarget[]): string {
  let out = text;
  for (const range of mentionRanges(text, targets)) {
    out = out.slice(0, range.start + 1) + range.target.name + out.slice(range.end);
  }
  return out;
}
