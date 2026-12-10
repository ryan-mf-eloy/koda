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
