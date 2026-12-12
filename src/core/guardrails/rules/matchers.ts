import { RuleMatcherSchema, type RuleMatcher } from '@koda/contracts/entities/guardrails';
import { KodaError } from '../../kernel';
import { normaliseWinParameter, normaliseWinProgram } from '../argv/pwsh-aliases';
import type { ShellTarget, SimpleCommand } from '../argv/types';
import { isWrapperProgram } from '../argv/wrappers';
import { globBase, globMatches, toSlashes } from './glob';

/**
 * Rule matchers (L09 §5.7.1): validation (`rule.invalid_matcher`, `rule.too_broad`) and the
 * per-kind match functions. Matching never uses substrings: commands compare tokens, hosts
 * compare labels, paths go through the compiled glob.
 */

export interface MatchEnv {
  /** The user's home directory (realpath), for `~` in globs. */
  home: string;
  /** macOS and Windows compare paths case-insensitively. */
  caseInsensitive: boolean;
}

export interface RuleShape {
  effect: 'allow' | 'ask';
  matcher: RuleMatcher;
  toolName: string | null;
  appliesUnattended: boolean;
}

/** Tools a `tool` matcher may not name: `shell` and tools whose classes depend on arguments. */
export interface ToolNameCheck {
  dynamicClasses(toolName: string): boolean;
}

const HOST = /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

const invalid = (detail: string) => new KodaError('rule.invalid_matcher', { detail });
const tooBroad = (detail: string) => new KodaError('rule.too_broad', { detail });

export function expandHome(glob: string, home: string): string {
  if (glob === '~') return home;
  if (glob.startsWith('~/') || glob.startsWith('~\\')) return `${home}/${glob.slice(2)}`;
  return glob;
}

function isAncestorOrSelf(base: string, of: string, caseInsensitive: boolean): boolean {
  const a = caseInsensitive ? base.toLowerCase() : base;
  const b = caseInsensitive ? of.toLowerCase() : of;
  return a === b || b.startsWith(a.endsWith('/') ? a : `${a}/`);
}

/** A path glob that covers `/`, `~`, a drive root, or an ancestor of `~`. */
export function pathTooBroad(glob: string, env: MatchEnv): boolean {
  const expanded = toSlashes(expandHome(glob, env.home));
  const base = globBase(expanded);
  if (base === '' || base === '/' || /^[A-Za-z]:\/?$/.test(base)) return true;
  return isAncestorOrSelf(base, toSlashes(env.home), env.caseInsensitive);
}

/** Validates a rule's fields; throws `rule.invalid_matcher` or `rule.too_broad`. */
export function validateRule(rule: RuleShape, env: MatchEnv, tools: ToolNameCheck): RuleMatcher {
  const parsed = RuleMatcherSchema.safeParse(rule.matcher);
  if (!parsed.success) throw invalid('matcher shape');
  const m = parsed.data;
  if (rule.appliesUnattended && rule.effect !== 'allow') throw invalid('applies_unattended on ask');
  if (m.kind === 'tool') {
    if (!rule.toolName) throw invalid('tool matcher without toolName');
    if (rule.toolName === 'shell' || tools.dynamicClasses(rule.toolName)) {
      throw invalid('tool matcher for shell or a dynamic-class tool');
    }
  } else if (rule.toolName) {
    throw invalid('toolName on a non-tool matcher');
  }
  if (m.kind === 'command') {
    if (/\s/.test(m.program)) throw invalid('program with whitespace');
    const name = m.program.toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '');
    const wrapper = isWrapperProgram(m.program) || isWrapperProgram(normaliseWinProgram(m.program));
    if (m.rest === 'any' && (wrapper || isWrapperProgram(name)))
      throw tooBroad('wrapper with rest any');
  }
  if (m.kind === 'path' && pathTooBroad(m.glob, env)) throw tooBroad('path glob');
  if (m.kind === 'host') {
    if (m.host === '*' || (m.host.startsWith('*') && !m.host.startsWith('*.')))
      throw tooBroad('host');
    if (!HOST.test(m.host)) throw invalid('host');
  }
  return m;
}

// ------------------------------------------------------------------------------------------

function sameProgram(rule: string, command: SimpleCommand, target: ShellTarget): boolean {
  if (command.name === null) return false;
  if (target === 'win32') return normaliseWinProgram(rule) === command.name;
  return rule === command.name;
}

function sameArg(rule: string, word: string, program: string, target: ShellTarget): boolean {
  if (target !== 'win32') return rule === word;
  if (rule.startsWith('-') || word.startsWith('-')) {
    return normaliseWinParameter(program, rule) === normaliseWinParameter(program, word);
  }
  return rule.toLowerCase() === word.toLowerCase();
}

/** `argv[0]` equals `program`, `argv[1..n]` equal `args` token by token, `rest` decides the tail. */
export function commandMatches(
  m: Extract<RuleMatcher, { kind: 'command' }>,
  command: SimpleCommand,
  target: ShellTarget,
): boolean {
  if (!sameProgram(m.program, command, target)) return false;
  if (command.args.length < m.args.length) return false;
  for (let i = 0; i < m.args.length; i++) {
    const word = command.args[i];
    if (!word || !sameArg(m.args[i] ?? '', word.text, command.name ?? '', target)) return false;
  }
  return m.rest === 'any' || command.args.length === m.args.length;
}

/** An `ask` rule also matches an opaque line containing its program as a word. */
export function opaqueLineMentions(
  program: string,
  words: readonly string[],
  target: ShellTarget,
): boolean {
  const name = target === 'win32' ? normaliseWinProgram(program) : program;
  return words.includes(name);
}

export function pathMatches(
  m: Extract<RuleMatcher, { kind: 'path' }>,
  abs: string,
  access: 'read' | 'write',
  env: MatchEnv,
): boolean {
  if (m.access !== access) return false;
  return globMatches(expandHome(m.glob, env.home), abs, { caseInsensitive: env.caseInsensitive });
}

export function hostMatches(m: Extract<RuleMatcher, { kind: 'host' }>, host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (m.host.startsWith('*.')) return h.endsWith(m.host.slice(1)) && h.length > m.host.length - 1;
  return h === m.host;
}

export interface Recipient {
  integrationId: string;
  accountId: string;
  target: string;
}

export function recipientMatches(
  m: Extract<RuleMatcher, { kind: 'recipient' }>,
  r: Recipient,
): boolean {
  return (
    m.integrationId === r.integrationId && m.accountId === r.accountId && m.target === r.target
  );
}
