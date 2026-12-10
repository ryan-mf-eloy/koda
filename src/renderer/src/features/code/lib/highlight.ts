import type { DiffHunk } from '@/domain';

/** One colored piece of a highlighted line. */
export interface SyntaxToken {
  content: string;
  color?: string;
}

/** Shiki theme pair; the diff follows the app's light/dark theme. */
export const SYNTAX_THEMES = {
  dark: 'github-dark-default',
  light: 'github-light-default',
} as const;
export type SyntaxTheme = keyof typeof SYNTAX_THEMES;

/** Our language names → Shiki grammar ids. Anything else renders as plain text. */
const GRAMMARS: Record<string, string> = {
  typescript: 'typescript',
  ts: 'typescript',
  tsx: 'tsx',
  javascript: 'javascript',
  js: 'javascript',
  jsx: 'jsx',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  markdown: 'markdown',
  md: 'markdown',
  css: 'css',
  shell: 'shellscript',
  bash: 'shellscript',
};

/** Language from a file extension, for files whose diff does not name one. */
export function languageFromPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return GRAMMARS[ext] ? ext : 'text';
}

interface Highlighter {
  codeToTokensBase: (
    code: string,
    options: { lang: string; theme: string },
  ) => { content: string; color?: string }[][];
  loadLanguage: (...langs: string[]) => Promise<void>;
  getLoadedLanguages: () => string[];
}

let highlighter: Promise<Highlighter> | null = null;

/** Loads Shiki on first use only; the diff renders as plain text until it arrives. */
function getHighlighter(): Promise<Highlighter> {
  highlighter ??= import('shiki').then(
    (shiki) =>
      shiki.createHighlighter({
        themes: [SYNTAX_THEMES.dark, SYNTAX_THEMES.light],
        langs: [],
      }) as unknown as Promise<Highlighter>,
  );
  return highlighter;
}

/** Per hunk, per line index: the tokens of that line (undefined when not highlighted). */
export type HunkTokens = (SyntaxToken[] | undefined)[][];

const cache = new Map<string, HunkTokens>();

/**
 * Highlights every line of a file's hunks. Each side (old = context + deletions, new = context +
 * additions) is highlighted as one block so multi-line constructs keep their colors.
 */
export async function highlightHunks(
  cacheKey: string,
  hunks: DiffHunk[],
  language: string,
  theme: SyntaxTheme,
): Promise<HunkTokens | null> {
  const grammar = GRAMMARS[language.toLowerCase()];
  if (!grammar) return null;
  const key = `${cacheKey}|${grammar}|${theme}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const shiki = await getHighlighter();
  if (!shiki.getLoadedLanguages().includes(grammar)) await shiki.loadLanguage(grammar);
  const options = { lang: grammar, theme: SYNTAX_THEMES[theme] };

  const result: HunkTokens = hunks.map((hunk) => {
    const oldSide = hunk.lines.filter((line) => line.kind !== 'add');
    const newSide = hunk.lines.filter((line) => line.kind !== 'del');
    const oldTokens = shiki.codeToTokensBase(oldSide.map((l) => l.content).join('\n'), options);
    const newTokens = shiki.codeToTokensBase(newSide.map((l) => l.content).join('\n'), options);
    let oldIndex = 0;
    let newIndex = 0;
    return hunk.lines.map((line) => {
      if (line.kind === 'del') return oldTokens[oldIndex++];
      if (line.kind === 'add') return newTokens[newIndex++];
      oldIndex++;
      return newTokens[newIndex++];
    });
  });
  cache.set(key, result);
  return result;
}
