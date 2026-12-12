import type { Word } from './types';

/**
 * The PowerShell tokenizer for `win32` targets (L09 §5.7.2, core4#18): command-argument mode of
 * one pipeline-free command. Single-quoted strings are literal (`''` embeds a quote); a
 * double-quoted string is literal only without `` ` `` and `$` (`""` embeds a quote). Anything
 * PowerShell would evaluate makes the line opaque.
 */

/** Characters that are opaque outside a literal string. */
const OPAQUE_CHARS = new Set([
  ';',
  '|',
  '&',
  '$',
  '(',
  ')',
  '@',
  '{',
  '}',
  '`',
  '\n',
  '\r',
  '>',
  '<',
  '#',
  ',',
]);

const ENCODED_COMMAND = 'encodedcommand';

export interface PwshTokens {
  words: Word[];
  opaque: boolean;
}

/** `-e`, `-en`, …, `-EncodedCommand`, also with `/`: a prefix of length ≥ 2 with its sigil. */
function isEncodedCommand(token: string): boolean {
  if (!/^[-/]/.test(token) || token.length < 2) return false;
  return ENCODED_COMMAND.startsWith(token.slice(1).toLowerCase());
}

export function tokenizePwsh(line: string): PwshTokens {
  const words: Word[] = [];
  let opaque = false;
  let i = 0;
  const n = line.length;
  while (i < n) {
    const c = line.charAt(i);
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    let text = '';
    let quoted = false;
    while (i < n && line.charAt(i) !== ' ' && line.charAt(i) !== '\t') {
      const d = line.charAt(i);
      if (d === "'" || d === '"') {
        quoted = true;
        i++;
        let closed = false;
        let body = '';
        while (i < n) {
          const e = line.charAt(i);
          if (e === d) {
            if (line.charAt(i + 1) === d) {
              body += d;
              i += 2;
              continue;
            }
            closed = true;
            i++;
            break;
          }
          body += e;
          i++;
        }
        if (!closed) opaque = true;
        if (d === '"' && (body.includes('`') || body.includes('$'))) opaque = true;
        text += body;
        continue;
      }
      if (OPAQUE_CHARS.has(d)) opaque = true;
      text += d;
      i++;
    }
    if (!quoted && (text === '--%' || isEncodedCommand(text))) opaque = true;
    // A quoted command word is a string expression, not a command: `literal` false marks it.
    const literal = !(quoted && words.length === 0);
    words.push({ text, literal, glob: false, assignment: null });
  }
  return { words, opaque };
}
