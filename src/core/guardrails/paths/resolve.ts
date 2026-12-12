import { realpathSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { KodaError } from '../../kernel';
import { components, inAny, isDenylisted, type ScopeRoots } from './scope';

/**
 * Steps 1–3 of the L09 §5.9 path check: make absolute and NFC, reject malformed paths, realpath
 * the deepest existing ancestor and append the rest (`..` there is rejected), then compare with
 * the realpathed roots and denylist component by component.
 */

export const MAX_PATH = 4_096;
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

export type PathFlavour = 'posix' | 'win32';

export interface ResolveOptions {
  cwd: string;
  flavour: PathFlavour;
  /** Realpath of an existing path; injected for tests of other platforms. */
  realpath?: (path: string) => string;
}

const invalid = (detail: string) => new KodaError('guardrail.invalid_path', { detail });

function checkSyntax(text: string, flavour: PathFlavour): void {
  if (text.length === 0) throw invalid('empty');
  if (text.includes('\0')) throw invalid('nul');
  if (text.length > MAX_PATH) throw invalid('length');
  if (flavour !== 'win32') return;
  if (text.startsWith('\\\\?\\') || text.startsWith('//?/')) throw invalid('extended_prefix');
  if (text.startsWith('\\\\') || text.startsWith('//')) throw invalid('unc');
  for (const part of components(text)) {
    if (DEVICE.test(part)) throw invalid('device_name');
    if (part.includes(':') && !/^[A-Za-z]:$/.test(part)) throw invalid('alternate_stream');
  }
}

const defaultRealpath = (path: string): string => realpathSync.native(path);

function isMissing(error: unknown): boolean {
  const code = (error as { code?: string }).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** Steps 1–2: the absolute realpath a path argument names (the target may not exist yet). */
export function resolvePath(text: string, options: ResolveOptions): string {
  checkSyntax(text, options.flavour);
  const lib = options.flavour === 'win32' ? win32 : posix;
  const absolute = lib.isAbsolute(text) ? text : lib.join(options.cwd, text);
  const nfc = absolute.normalize('NFC');
  const real = options.realpath ?? defaultRealpath;
  const rest: string[] = [];
  let current = lib.normalize(nfc);
  // `lib.normalize` folds `..` lexically; the original text must not climb out after realpath.
  if (components(text).includes('..')) throw invalid('dot_dot');
  for (;;) {
    try {
      const base = real(current);
      const joined = rest.length === 0 ? base : lib.join(base, ...rest.reverse());
      return options.flavour === 'win32' ? joined.replace(/\\/g, '/') : joined;
    } catch (error) {
      if (!isMissing(error)) throw invalid('unresolvable');
      const parent = lib.dirname(current);
      if (parent === current) throw invalid('no_existing_ancestor');
      rest.push(lib.basename(current));
      current = parent;
    }
  }
}

export type Access = 'read' | 'write';

/** Step 3: the denylist applies in every mode; scope applies when `enforceScope`. */
export function checkScope(
  abs: string,
  scope: ScopeRoots,
  access: Access,
  enforceScope: boolean,
): void {
  if (isDenylisted(abs, scope))
    throw new KodaError('guardrail.denylisted_path', { detail: access });
  if (!enforceScope) return;
  const roots = access === 'read' ? scope.read : scope.write;
  if (!inAny(abs, roots, scope.caseInsensitive)) {
    throw new KodaError('guardrail.outside_scope', { detail: access });
  }
}

/** Realpaths each root that exists (roots and denylist are compared as realpaths, §5.9). */
export function realpathAll(paths: readonly string[], realpath = defaultRealpath): string[] {
  return paths.map((path) => {
    try {
      return realpath(path);
    } catch {
      return path;
    }
  });
}
