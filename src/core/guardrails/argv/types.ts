/**
 * The parsed shape of a shell line (L09 §5.7.2). Both tokenizers (POSIX and PowerShell) produce
 * it; rules, the read-only classification and the dangerous-pattern table read only this.
 */

export type ShellTarget = 'posix' | 'win32';

/** One word after quote removal. */
export interface Word {
  text: string;
  /** False when it holds a `$`, a backtick, a leading `~`, `{`, `}` or an unquoted glob. */
  literal: boolean;
  /** An unquoted `*`, `?` or `[`. */
  glob: boolean;
  /** Set for `NAME=value` words whose name part is unquoted: the name. */
  assignment: string | null;
}

export type RedirectOp = '>' | '>>' | '<' | '2>' | '2>&1' | '&>' | 'other';

export interface Redirect {
  op: RedirectOp;
  target: Word | null;
}

export interface SimpleCommand {
  /** Names of the leading `NAME=value` assignments. */
  assignments: string[];
  /** The program word as written; null for an assignment-only command. */
  program: Word | null;
  /**
   * The program name used for matching: as written on POSIX; on `win32` lower-cased, without one
   * trailing `.exe`/`.cmd`/`.bat`/`.ps1`, with the built-in alias resolved (also lower-cased).
   */
  name: string | null;
  args: Word[];
  redirects: Redirect[];
  /** Index of the pipeline (`|`) the command belongs to. */
  pipeline: number;
  /** Inner commands of an unwrapping wrapper (`timeout 5 rm x`, `find -exec`), outermost first. */
  inner: SimpleCommand[];
}

export interface CommandLine {
  target: ShellTarget;
  /** §5.7.2 opaque: matches no allow rule; ask rules and §5.7.4 match its words. */
  opaque: boolean;
  /** Top-level simple commands as written. */
  commands: SimpleCommand[];
  /** Every name-like token of the line, normalised like `name` (for opaque-line lookups). */
  words: string[];
  /**
   * Set when the line is opaque only because it is one top-level command-string wrapper whose
   * words are all literal (`cmd /c dir`): its full argv, which an allow rule with
   * `rest: 'none'` may match exactly (§5.7.1 "wrappers get the full argv").
   */
  exactArgv?: readonly string[];
}

/** The commands as written plus every inner command of unwrapping wrappers. */
export function expandedCommands(line: CommandLine): SimpleCommand[] {
  const out: SimpleCommand[] = [];
  const visit = (command: SimpleCommand) => {
    out.push(command);
    for (const inner of command.inner) visit(inner);
  };
  for (const command of line.commands) visit(command);
  return out;
}

export function literalWord(text: string): Word {
  return { text, literal: true, glob: false, assignment: null };
}
