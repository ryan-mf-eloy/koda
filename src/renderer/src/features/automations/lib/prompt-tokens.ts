/**
 * Plain-text syntax of an automation's instructions:
 * - `@Nova` mentions an agent (by name, case-insensitive, whole names only);
 * - `@skill:release-notes` asks the agent to load a skill (by its slug);
 * - `{{date}}` is a variable filled in when the automation runs.
 * Everything else is plain text. Unknown mentions stay plain text.
 */

export interface PromptAgentRef {
  id: string;
  name: string;
}

export interface PromptSkillRef {
  id: string;
  /** Slug, e.g. `release-notes`. */
  name: string;
}

export interface PromptRefs {
  agents: PromptAgentRef[];
  skills: PromptSkillRef[];
}

export type PromptSegment =
  | { kind: 'text'; text: string }
  | { kind: 'agent'; text: string; id: string }
  | { kind: 'skill'; text: string; id: string }
  | { kind: 'variable'; text: string; name: string };

export const SKILL_PREFIX = 'skill:';

export const agentToken = (name: string) => `@${name}`;
export const skillToken = (slug: string) => `@${SKILL_PREFIX}${slug}`;

// `@` must start the text or follow something that is not part of a word (so `me@nova.dev` is
// not a mention). Variables are `{{ name }}` with letters, digits, `_` and `.`.
const TOKEN =
  /\{\{\s*([\p{L}\p{N}_.]+)\s*\}\}|(?<![\p{L}\p{N}_@])@(skill:[\p{L}\p{N}_-]+|[\p{L}\p{N}_]+)/gu;

/** Splits instructions into text, agent mentions, skill mentions and variables. */
export function tokenizePrompt(text: string, refs: PromptRefs): PromptSegment[] {
  const agents = new Map(refs.agents.map((agent) => [agent.name.toLowerCase(), agent]));
  const skills = new Map(refs.skills.map((skill) => [skill.name.toLowerCase(), skill]));
  const segments: PromptSegment[] = [];
  let last = 0;
  const push = (segment: PromptSegment, at: number) => {
    if (at > last) segments.push({ kind: 'text', text: text.slice(last, at) });
    segments.push(segment);
    last = at + segment.text.length;
  };
  for (const match of text.matchAll(TOKEN)) {
    const raw = match[0];
    const at = match.index;
    if (match[1] !== undefined) {
      push({ kind: 'variable', text: raw, name: match[1] }, at);
      continue;
    }
    const body = match[2] ?? '';
    if (body.toLowerCase().startsWith(SKILL_PREFIX)) {
      const skill = skills.get(body.slice(SKILL_PREFIX.length).toLowerCase());
      if (skill) push({ kind: 'skill', text: raw, id: skill.id }, at);
      continue;
    }
    const agent = agents.get(body.toLowerCase());
    if (agent) push({ kind: 'agent', text: raw, id: agent.id }, at);
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) });
  return segments;
}

/** Agents and skills a prompt mentions, once each, in order of first mention. */
export function promptReferences(text: string, refs: PromptRefs) {
  const segments = tokenizePrompt(text, refs);
  const ids = (kind: 'agent' | 'skill') => [
    ...new Set(segments.flatMap((segment) => (segment.kind === kind ? [segment.id] : []))),
  ];
  return { agentIds: ids('agent'), skillIds: ids('skill') };
}

/** An `@` being typed right before the caret. */
export interface MentionTrigger {
  /** Index of the `@`. */
  start: number;
  /** Text typed after `@`, without the `skill:` prefix. */
  query: string;
  /** `skill` once `@skill:` has been typed; otherwise both agents and skills are offered. */
  scope: 'all' | 'skill';
}

/** Finds an open `@mention` right before the caret, or null. */
export function findMentionTrigger(text: string, caret: number): MentionTrigger | null {
  const before = text.slice(0, caret);
  const match = /(?<![\p{L}\p{N}_@])@([\p{L}\p{N}_:-]*)$/u.exec(before);
  if (!match) return null;
  const typed = match[1] ?? '';
  const start = caret - typed.length - 1;
  if (typed.toLowerCase().startsWith(SKILL_PREFIX)) {
    return { start, query: typed.slice(SKILL_PREFIX.length), scope: 'skill' };
  }
  if (typed.includes(':')) return null;
  return { start, query: typed, scope: 'all' };
}

export interface MentionCandidate {
  name: string;
  /** Other text that also matches (role, skill title). */
  keywords?: string;
}

/** Name prefix first, then name contains, then keywords. Keeps the given order within a rank. */
export function filterCandidates<T extends MentionCandidate>(items: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const rank = (item: T) => {
    const name = item.name.toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    if ((item.keywords ?? '').toLowerCase().includes(q)) return 2;
    return -1;
  };
  return items
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}

export interface TextEdit {
  text: string;
  caret: number;
}

/** Replaces the typed `@query` (from `start` to the caret) with `token` and one space. */
export function completeMention(
  text: string,
  start: number,
  caret: number,
  token: string,
): TextEdit {
  const after = text.slice(caret).replace(/^ /, '');
  const replacement = `${token} `;
  return { text: text.slice(0, start) + replacement + after, caret: start + replacement.length };
}

/**
 * Inserts `snippet` over the selection, adding a space before it when it would otherwise glue
 * onto a word (so a mention stays a mention).
 */
export function insertAt(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  snippet: string,
): TextEdit {
  const before = text.slice(0, selectionStart);
  const pad = before.length > 0 && !/\s$/.test(before) && snippet.startsWith('@') ? ' ' : '';
  const inserted = pad + snippet;
  return {
    text: before + inserted + text.slice(selectionEnd),
    caret: selectionStart + inserted.length,
  };
}
