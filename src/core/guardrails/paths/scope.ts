import { hasGitComponent } from '../argv/judge';

/**
 * Component-wise scope comparison (L09 §5.9 step 3) over absolute, already realpathed paths:
 * never a string prefix (`/a/bc` is not inside `/a/b`), case-insensitive on macOS and Windows.
 */

export interface ScopeRoots {
  /** Realpaths readable by the run (§5.9 table). */
  read: readonly string[];
  /** Realpaths writable by the run. */
  write: readonly string[];
  /** Realpathed denylist (built-in plus `guardrails.denylistExtra`). */
  denylist: readonly string[];
  /** The session working root, for relative operands. */
  cwd: string;
  caseInsensitive: boolean;
}

export function components(path: string): string[] {
  return path
    .replace(/\\/g, '/')
    .split('/')
    .filter((part) => part.length > 0 && part !== '.');
}

function key(part: string, caseInsensitive: boolean): string {
  const nfc = part.normalize('NFC');
  return caseInsensitive ? nfc.toLowerCase() : nfc;
}

/** True when `path` equals `root` or is below it, component by component. */
export function isWithin(path: string, root: string, caseInsensitive: boolean): boolean {
  const p = components(path);
  const r = components(root);
  if (r.length > p.length) return false;
  for (let i = 0; i < r.length; i++) {
    if (key(r[i] ?? '', caseInsensitive) !== key(p[i] ?? '', caseInsensitive)) return false;
  }
  // A Windows drive root must match its drive (`C:` vs `D:` already compared above).
  return true;
}

export function samePath(a: string, b: string, caseInsensitive: boolean): boolean {
  return isWithin(a, b, caseInsensitive) && isWithin(b, a, caseInsensitive);
}

export const inAny = (path: string, roots: readonly string[], ci: boolean) =>
  roots.some((root) => isWithin(path, root, ci));

export function isDenylisted(path: string, scope: ScopeRoots): boolean {
  return inAny(path, scope.denylist, scope.caseInsensitive);
}

export function insideGit(path: string): boolean {
  return hasGitComponent(path);
}

/** Joins a relative operand to the working root (lexically; the caller realpaths when it can). */
export function resolveAgainst(cwd: string, text: string): string {
  if (/^[A-Za-z]:[\\/]/.test(text)) return text.replace(/\\/g, '/');
  if (text.startsWith('/')) return text;
  const parts = components(cwd);
  for (const part of components(text)) {
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  const drive = /^[A-Za-z]:/.test(cwd);
  return drive ? parts.join('/') : `/${parts.join('/')}`;
}
