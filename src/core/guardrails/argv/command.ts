import { normaliseWinProgram } from './pwsh-aliases';
import type { Redirect, ShellTarget, SimpleCommand, Word } from './types';
import { isCommandString, unwrap } from './wrappers';

/**
 * Builds a `SimpleCommand` from its words and applies the opacity rules of L09 §5.7.2 that look
 * at a single command: dangerous assignments, a non-literal or reserved program, command-string
 * wrappers, and unwrapping wrappers whose inner command cannot be located (recursively).
 */

/** Assignments that make the line opaque: they change what or how a program runs. */
const OPAQUE_ASSIGNMENT =
  /^(PATH|LD_.*|DYLD_.*|NODE_OPTIONS|PYTHONPATH|BASH_ENV|ENV|PROMPT_COMMAND|IFS|GIT_.*)$/;

const OPAQUE_PROGRAMS = new Set(['eval', 'exec', 'source', '.']);

/** Shell keywords: compound commands, never a simple command. */
const RESERVED = new Set([
  '!',
  '{',
  '}',
  '[[',
  ']]',
  'if',
  'then',
  'else',
  'elif',
  'fi',
  'for',
  'while',
  'until',
  'do',
  'done',
  'case',
  'esac',
  'function',
  'select',
  'coproc',
]);

/** Depth guard for `sudo sudo sudo …`: past it the line is opaque. */
const MAX_DEPTH = 8;

export interface BuildState {
  opaque: boolean;
  /** A top-level command-string wrapper (`cmd /c dir`): opaque, but an exact rule may match. */
  commandString?: boolean;
}

export function programName(text: string, target: ShellTarget): string {
  return target === 'win32' ? normaliseWinProgram(text) : text;
}

export function buildCommand(
  words: readonly Word[],
  redirects: Redirect[],
  pipeline: number,
  target: ShellTarget,
  state: BuildState,
  depth = 0,
): SimpleCommand {
  const assignments: string[] = [];
  let k = 0;
  while (k < words.length && words[k]?.assignment != null) {
    const name = words[k]?.assignment ?? '';
    assignments.push(name);
    if (OPAQUE_ASSIGNMENT.test(name)) state.opaque = true;
    k++;
  }
  const program = words[k] ?? null;
  const args = words.slice(k + 1);
  const command: SimpleCommand = {
    assignments,
    program,
    name: program ? programName(program.text, target) : null,
    args,
    redirects,
    pipeline,
    inner: [],
  };
  if (!program || command.name === null) return command;
  const name = command.name;
  if (!program.literal || OPAQUE_PROGRAMS.has(name) || RESERVED.has(name)) state.opaque = true;
  if (isCommandString(name, args, target)) {
    if (depth === 0) state.commandString = true;
    else state.opaque = true;
  }
  if (depth >= MAX_DEPTH) {
    state.opaque = true;
    return command;
  }
  const unwrapped = unwrap(name, args, target);
  if (unwrapped) {
    if (unwrapped.opaque) state.opaque = true;
    command.inner = unwrapped.inner.map((inner) =>
      buildCommand(inner, [], pipeline, target, state, depth + 1),
    );
  }
  return command;
}

/** Name-like tokens of a line, for the opaque-line lookups of ask rules and §5.7.4. */
export function lineWords(line: string, target: ShellTarget): string[] {
  return line
    .split(/[^A-Za-z0-9_.-]+/)
    .filter((w) => w.length > 0)
    .map((w) => programName(w, target));
}
