import { matchesGlob } from 'node:path';

/**
 * The subset of `.gitignore` that `list_dir` and the search fallback honour (L08 §5.10): blank
 * lines and `#` comments, `!` negation (last match wins), a trailing `/` (directories only), a
 * leading or inner `/` (anchored to the file's directory), otherwise a match at any depth.
 * A reviewed ripgrep search applies this subset in the Core. Otherwise ripgrep reads its rules.
 */

interface Rule {
  negate: boolean;
  dirOnly: boolean;
  glob: string;
}

export interface IgnoreMatcher {
  /** `path` is relative to the directory holding the `.gitignore`, `/`-separated. */
  ignored(path: string, isDir: boolean): boolean;
}

export function parseGitignore(text: string): IgnoreMatcher {
  const rules: Rule[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/(?<!\\)\s+$/, '');
    if (line === '' || line.startsWith('#')) continue;
    const negate = line.startsWith('!');
    if (negate) line = line.slice(1);
    const dirOnly = line.endsWith('/');
    if (dirOnly) line = line.slice(0, -1);
    const anchored = line.includes('/');
    if (line.startsWith('/')) line = line.slice(1);
    if (line === '') continue;
    rules.push({ negate, dirOnly, glob: anchored ? line : `**/${line}` });
  }
  const matches = (path: string, rule: Rule) =>
    matchesGlob(path, rule.glob) || matchesGlob(path, `${rule.glob}/**`);
  return {
    ignored(path, isDir) {
      let result = false;
      for (const rule of rules) {
        if (rule.dirOnly && !isDir && !matchesGlob(path, `${rule.glob}/**`)) continue;
        if (matches(path, rule)) result = !rule.negate;
      }
      return result;
    },
  };
}

export const NO_IGNORE: IgnoreMatcher = { ignored: () => false };
