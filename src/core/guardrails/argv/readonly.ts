import type { PathJudge } from './judge';
import type { CommandLine, SimpleCommand, Word } from './types';

/**
 * Read-only command classification (L09 §5.7.3). Only for a POSIX line while the sandbox is
 * active (the caller checks both): a non-opaque line whose every simple command is in the table,
 * with only literal arguments and no output redirection other than to `/dev/null`, is `read`.
 * Its path operands and input redirection targets are returned for the read-root, denylist and
 * sensitive-file checks; recursive or glob reads return the paths to scan for sensitive files.
 */

const TABLE: Readonly<Record<string, readonly string[]>> = {
  ls: [],
  pwd: [],
  cat: [],
  head: [],
  wc: [],
  stat: [],
  du: [],
  df: [],
  which: [],
  basename: [],
  dirname: [],
  realpath: [],
  sha256sum: [],
  md5sum: [],
  cmp: [],
  diff: [],
  echo: [],
  printf: [],
  uname: [],
  whoami: [],
  tail: ['-f', '-F', '--follow'],
  sort: ['-o', '--output', '--compress-program', '--files0-from', '--random-source'],
  uniq: [],
  tree: ['-o'],
  date: ['-s', '--set'],
  file: ['-C', '--compile', '-m', '--magic-file'],
  grep: ['--pre', '--pre-glob', '--hostname-bin'],
  rg: ['--pre', '--pre-glob', '--hostname-bin'],
  find: [
    '-exec',
    '-execdir',
    '-ok',
    '-okdir',
    '-delete',
    '-fprint',
    '-fprint0',
    '-fprintf',
    '-fls',
  ],
  jq: [],
};

/** Programs whose operands are not paths. */
const NO_PATHS = new Set([
  'pwd',
  'which',
  'basename',
  'dirname',
  'echo',
  'printf',
  'uname',
  'whoami',
  'date',
]);

/** Content readers of the glob rule. */
const CONTENT_READERS = new Set([
  'cat',
  'head',
  'tail',
  'grep',
  'rg',
  'wc',
  'sha256sum',
  'md5sum',
  'cmp',
  'diff',
  'uniq',
  'sort',
  'jq',
  'file',
]);

/** The first operand is a pattern or a filter, not a path. */
const PATTERN_FIRST = new Set(['grep', 'rg', 'jq']);

export interface ReadOnlyResult {
  readOnly: boolean;
  /** Absolute paths read (operands and `<` targets). */
  readPaths: string[];
  /** Absolute directories to scan for sensitive files (recursive or glob reads). */
  scanPaths: string[];
}

const NOT_READ: ReadOnlyResult = { readOnly: false, readPaths: [], scanPaths: [] };

/** True when `arg` names a forbidden option of `program` (exact, attached value, cluster, prefix). */
function forbidden(program: string, arg: string): boolean {
  if (program === 'find') return (TABLE.find ?? []).includes(arg);
  for (const option of TABLE[program] ?? []) {
    if (option.startsWith('--')) {
      const name = arg.split('=')[0] ?? arg;
      if (name.length > 3 && option.startsWith(name)) return true;
    } else if (/^-[A-Za-z]+$/.test(arg) && !arg.startsWith('--') && arg.includes(option.slice(1))) {
      return true;
    } else if (arg.startsWith(option)) {
      return true;
    }
  }
  return false;
}

function operandsOf(command: SimpleCommand): Word[] {
  const out: Word[] = [];
  let ended = false;
  for (const arg of command.args) {
    if (!ended && arg.text === '--') {
      ended = true;
      continue;
    }
    if (!ended && arg.text.startsWith('-') && arg.text.length > 1) continue;
    out.push(arg);
  }
  return out;
}

const recursiveFlag = (args: readonly Word[]) =>
  args.some((a) => a.text === '--recursive' || /^-[A-Za-z]*[rR][A-Za-z]*$/.test(a.text));

function classifyCommand(command: SimpleCommand, judge: PathJudge, out: ReadOnlyResult): boolean {
  const name = command.name;
  if (!name || command.assignments.length > 0 || !Object.hasOwn(TABLE, name)) return false;
  if (command.inner.length > 0) return false;
  for (const arg of command.args) if (forbidden(name, arg.text)) return false;
  for (const arg of command.args) {
    if (!arg.literal && !(arg.glob && CONTENT_READERS.has(name))) return false;
    if (/[{}$`]/.test(arg.text) || arg.text.startsWith('~')) return false;
  }
  let operands = operandsOf(command);
  if (name === 'uniq' && operands.length > 1) return false;
  if (name === 'jq') {
    for (let i = 0; i < command.args.length; i++) {
      const text = command.args[i]?.text ?? '';
      if (text !== '--rawfile' && text !== '--slurpfile') continue;
      const file = command.args[i + 2];
      if (!file || !judge.inReadRoots(judge.resolve(file.text))) return false;
    }
  }
  if (name === 'find') {
    const end = command.args.findIndex((a) => /^[-(!]/.test(a.text));
    operands = (end < 0 ? command.args : command.args.slice(0, end)).filter((a) => a.literal);
    if (operands.length === 0)
      operands = [{ text: '.', literal: true, glob: false, assignment: null }];
  }
  if (NO_PATHS.has(name)) return true;
  const hasPattern = command.args.some((a) => /^(-e|-f|--regexp|--file)/.test(a.text));
  const paths = PATTERN_FIRST.has(name) && !hasPattern ? operands.slice(1) : operands;
  for (const word of paths) {
    if (word.glob) {
      const dir = word.text.slice(0, Math.max(0, word.text.search(/[*?[]/)));
      const base = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/') + 1) : '.';
      out.scanPaths.push(judge.resolve(base === '' ? '/' : base));
    } else {
      out.readPaths.push(judge.resolve(word.text));
    }
  }
  if (name === 'rg' && paths.length === 0) out.scanPaths.push(judge.resolve('.'));
  else if (CONTENT_READERS.has(name) && recursiveFlag(command.args)) {
    const targets =
      paths.length === 0 ? [judge.resolve('.')] : paths.map((w) => judge.resolve(w.text));
    out.scanPaths.push(...targets);
  }
  return true;
}

export function classifyReadOnly(line: CommandLine, judge: PathJudge): ReadOnlyResult {
  if (line.opaque || line.target !== 'posix' || line.commands.length === 0) return NOT_READ;
  const out: ReadOnlyResult = { readOnly: true, readPaths: [], scanPaths: [] };
  for (const command of line.commands) {
    for (const redirect of command.redirects) {
      const target = redirect.target;
      if (redirect.op === '2>&1') continue;
      if (redirect.op === '<' && target?.literal) {
        out.readPaths.push(judge.resolve(target.text));
        continue;
      }
      const output =
        redirect.op === '>' || redirect.op === '>>' || redirect.op === '2>' || redirect.op === '&>';
      if (output && target?.literal && target.text === '/dev/null') continue;
      return NOT_READ;
    }
    if (!classifyCommand(command, judge, out)) return NOT_READ;
  }
  return out;
}
