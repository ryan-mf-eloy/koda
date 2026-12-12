import type { RedirectOp, Word } from './types';

/**
 * A hand-written lexer for the POSIX subset of L09 §5.7.2 (no regex backtracking, §8): words with
 * single and double quotes and backslash escapes, the list and pipeline operators and the
 * redirections. Anything outside the subset sets `opaque`; it never guesses.
 */

export type Token =
  | { type: 'word'; word: Word }
  | { type: 'op'; op: '|' | '||' | '&&' | ';' | '&' }
  | { type: 'redirect'; op: RedirectOp; needsTarget: boolean };

const NAME_START = /[A-Za-z_]/;
const NAME_CHAR = /[A-Za-z0-9_]/;
const SPECIAL_PARAM = /[?$#@*!\-0-9]/;
const META = new Set([' ', '\t', '\n', '\r', '|', '&', ';', '<', '>', '(', ')']);

export interface LexResult {
  tokens: Token[];
  opaque: boolean;
}

export function lexPosix(line: string): LexResult {
  const tokens: Token[] = [];
  let opaque = false;
  let i = 0;
  const n = line.length;
  const at = (k: number) => line.charAt(k);

  const redirect = (fd: string): void => {
    const c = at(i);
    const push = (op: RedirectOp, needsTarget: boolean, width: number) => {
      tokens.push({ type: 'redirect', op, needsTarget });
      i += width;
    };
    if (c === '<') {
      const next = at(i + 1);
      if (next === '<') {
        if (at(i + 2) === '<') return push('other', true, 3);
        opaque = true; // here-document
        return push('other', false, 2);
      }
      if (next === '(') {
        opaque = true; // process substitution
        return push('other', false, 1);
      }
      if (next === '>' || next === '&') return push('other', next === '>', 2);
      return push(fd === '' || fd === '0' ? '<' : 'other', true, 1);
    }
    const next = at(i + 1);
    if (next === '(') {
      opaque = true;
      return push('other', false, 1);
    }
    if (next === '&') {
      if (fd === '2' && at(i + 2) === '1' && META.has(at(i + 3) || ' '))
        return push('2>&1', false, 3);
      const dup = /[0-9-]/.test(at(i + 2));
      return push('other', !dup, dup ? 3 : 2);
    }
    const append = next === '>';
    const width = append || next === '|' ? 2 : 1;
    if (fd === '' || fd === '1') return push(append ? '>>' : '>', true, width);
    if (fd === '2') return push('2>', true, width);
    return push('other', true, width);
  };

  const word = (): Word => {
    let text = '';
    let literal = true;
    let glob = false;
    let quotedYet = false;
    let assignment: string | null = null;
    const start = i;
    while (i < n && !META.has(at(i))) {
      const c = at(i);
      if (c === '=' && assignment === null && !quotedYet) {
        const name = line.slice(start, i);
        if (NAME_START.test(name.charAt(0)) && [...name].every((ch) => NAME_CHAR.test(ch))) {
          assignment = name;
        }
      }
      if (c === "'") {
        quotedYet = true;
        const end = line.indexOf("'", i + 1);
        if (end < 0) {
          opaque = true;
          text += line.slice(i + 1);
          i = n;
          break;
        }
        text += line.slice(i + 1, end);
        i = end + 1;
        continue;
      }
      if (c === '"') {
        quotedYet = true;
        i++;
        let closed = false;
        while (i < n) {
          const d = at(i);
          if (d === '"') {
            closed = true;
            i++;
            break;
          }
          if (d === '\\' && '$`"\\\n'.includes(at(i + 1)) && i + 1 < n) {
            if (at(i + 1) !== '\n') text += at(i + 1);
            i += 2;
            continue;
          }
          if (d === '`') opaque = true;
          if (d === '$') {
            const e = at(i + 1);
            if (e === '(') opaque = true;
            else if (e === '{' || NAME_START.test(e) || SPECIAL_PARAM.test(e)) literal = false;
          }
          text += d;
          i++;
        }
        if (!closed) opaque = true;
        continue;
      }
      if (c === '\\') {
        if (at(i + 1) !== '\n') text += at(i + 1);
        i += 2;
        continue;
      }
      if (c === '`') opaque = true;
      if (c === '$') {
        const e = at(i + 1);
        if (e === '(') opaque = true;
        else if (e === '{') {
          literal = false;
          const end = line.indexOf('}', i);
          if (end < 0) opaque = true;
          text += line.slice(i, end < 0 ? n : end + 1);
          i = end < 0 ? n : end + 1;
          continue;
        } else if (NAME_START.test(e) || SPECIAL_PARAM.test(e)) literal = false;
      }
      if (c === '*' || c === '?' || c === '[') {
        glob = true;
        literal = false;
      }
      if (c === '{' || c === '}') literal = false;
      if (c === '~' && i === start) literal = false;
      text += c;
      i++;
    }
    return { text, literal, glob, assignment };
  };

  while (i < n) {
    const c = at(i);
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    if (c === '\n' || c === '\r') {
      tokens.push({ type: 'op', op: ';' });
      i++;
      continue;
    }
    if (c === '#') {
      while (i < n && at(i) !== '\n') i++;
      continue;
    }
    if (c === '|') {
      if (at(i + 1) === '|') tokens.push({ type: 'op', op: '||' });
      else tokens.push({ type: 'op', op: '|' });
      i += at(i + 1) === '|' || at(i + 1) === '&' ? 2 : 1;
      continue;
    }
    if (c === '&') {
      if (at(i + 1) === '&') {
        tokens.push({ type: 'op', op: '&&' });
        i += 2;
      } else if (at(i + 1) === '>') {
        tokens.push({ type: 'redirect', op: '&>', needsTarget: true });
        i += at(i + 2) === '>' ? 3 : 2;
      } else {
        tokens.push({ type: 'op', op: '&' });
        i++;
      }
      continue;
    }
    if (c === ';') {
      if (at(i + 1) === ';') opaque = true;
      tokens.push({ type: 'op', op: ';' });
      i++;
      continue;
    }
    if (c === '(' || c === ')') {
      opaque = true;
      i++;
      continue;
    }
    if (c === '<' || c === '>') {
      redirect('');
      continue;
    }
    const digits = /^[0-9]+/.exec(line.slice(i, i + 4));
    if (digits && (at(i + digits[0].length) === '<' || at(i + digits[0].length) === '>')) {
      i += digits[0].length;
      redirect(digits[0]);
      continue;
    }
    tokens.push({ type: 'word', word: word() });
  }
  return { tokens, opaque };
}
