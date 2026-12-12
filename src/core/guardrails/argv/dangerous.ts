import { hasGitComponent, type PathJudge } from './judge';
import { lineWords } from './command';
import { parseCommandLine } from './parse';
import { normaliseWinParameter } from './pwsh-aliases';
import { expandedCommands, type CommandLine, type SimpleCommand, type Word } from './types';

/**
 * The dangerous-pattern table (L09 §5.7.4, step 21), the git-configuration writes of §5.9 (step
 * 17) and the recursive deletes of step 20. Matched against every simple command and every inner
 * command of an unwrapping wrapper, after alias resolution. A path operand that is not a literal,
 * or is absent, counts as outside the write roots.
 */

/** Program names of the table (normalised); an opaque line containing one is treated as matching. */
const DANGEROUS_NAMES = new Set([
  'rm',
  'git',
  'chmod',
  'chown',
  'dd',
  'diskutil',
  'format',
  'curl',
  'wget',
  'kill',
  'shutdown',
  'reboot',
  'npm',
  'cargo',
  'twine',
  'gem',
  'find',
  'remove-item',
  'icacls',
  'takeown',
  'format-volume',
  'clear-disk',
  'remove-partition',
  'diskpart',
  'invoke-expression',
  'invoke-webrequest',
  'invoke-restmethod',
  'stop-computer',
  'restart-computer',
  'set-executionpolicy',
  'reg',
  'publish-module',
  'publish-script',
  'dotnet',
]);

/** POSIX shells whose `-c` string is parsed for step 21 when the line is a lone exact argv. */
const POSIX_SHELLS = new Set(['sh', 'bash', 'rbash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'yash']);

/** Programs that run what is piped into them: shells and script interpreters. */
const PIPE_RUNNERS =
  /^(sh|bash|zsh|dash|ksh|mksh|fish|csh|tcsh|ash|busybox|python[0-9.]*|perl[0-9.]*|ruby[0-9.]*|node(js)?|php[0-9.]*|deno|bun|lua[0-9.]*|tclsh|osascript|pwsh|powershell|iex|invoke-expression)$/;

/** `git` global options before the subcommand; the ones in `GIT_VALUE` take the next word. */
const GIT_VALUE = new Set([
  '-C',
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--exec-path',
  '--config-env',
  '--super-prefix',
]);

const shortCluster = (text: string, letter: string) =>
  new RegExp(`^-[A-Za-z]*${letter}[A-Za-z]*$`).test(text);
/**
 * A GNU/getopt long option or any abbreviation of it (`--rec` for `--recursive`, `--forc=x` for
 * `--force`): ambiguous prefixes are counted too, which only ever asks more (adv-m3 #17).
 */
export const longOption = (text: string, full: string): boolean => {
  const name = text.split('=')[0] ?? text;
  return name.length > 2 && name.startsWith('--') && full.startsWith(name);
};
const hasArg = (args: readonly Word[], test: (t: string) => boolean) =>
  args.some((a) => test(a.text));

/** The subcommand of a `git` call and its arguments, global options skipped. */
export function gitSubcommand(command: SimpleCommand): { sub: string; args: Word[] } | null {
  if (command.base !== 'git') return null;
  const args = command.args;
  let i = 0;
  while (i < args.length) {
    const text = args[i]?.text ?? '';
    if (!text.startsWith('-')) break;
    i += GIT_VALUE.has(text) ? 2 : 1;
  }
  const sub = args[i];
  return sub ? { sub: sub.text, args: args.slice(i + 1) } : null;
}

/** Path operands of a recursive delete (`rm -r`, `find -delete`, `Remove-Item -Recurse`, `rd /s`). */
export function recursiveDeleteTargets(command: SimpleCommand): (Word | null)[] | null {
  const name = command.base;
  const args = command.args;
  const operands = (list: readonly Word[]) => {
    const found = list.filter((a) => !a.text.startsWith('-') && !a.text.startsWith('/'));
    return found.length > 0 ? found : [null];
  };
  if (
    name === 'rm' &&
    hasArg(args, (t) => longOption(t, '--recursive') || shortCluster(t, '[rR]'))
  ) {
    return args.filter((a) => !a.text.startsWith('-')).length > 0
      ? args.filter((a) => !a.text.startsWith('-'))
      : [null];
  }
  if (name === 'find' && hasArg(args, (t) => t === '-delete')) {
    const end = args.findIndex((a) => /^[-(!]/.test(a.text));
    const starts = end < 0 ? args : args.slice(0, end);
    return starts.length > 0
      ? starts
      : [{ text: '.', literal: true, glob: false, assignment: null }];
  }
  if (name === 'remove-item') {
    const written = command.program?.text.toLowerCase().replace(/\.(exe|cmd|bat)$/, '') ?? '';
    const cmdStyle =
      ['rd', 'rmdir', 'del', 'erase'].includes(written) && hasArg(args, (t) => /^\/s$/i.test(t));
    const recurse = hasArg(args, (t) => normaliseWinParameter('remove-item', t) === '-recurse');
    if (!recurse && !cmdStyle) return null;
    const pathIndex = args.findIndex((a) =>
      ['-path', '-literalpath'].includes(normaliseWinParameter('remove-item', a.text)),
    );
    if (pathIndex >= 0) return [args[pathIndex + 1] ?? null];
    return operands(args);
  }
  return null;
}

function outsideOrRoot(word: Word | null, judge: PathJudge): boolean {
  if (!word || !word.literal) return true;
  const abs = judge.resolve(word.text);
  return !judge.inWriteRoots(abs) || judge.isWriteRoot(abs);
}

function gitDangerous(command: SimpleCommand): boolean {
  const git = gitSubcommand(command);
  if (!git) return false;
  const { sub, args } = git;
  if (sub === 'push') {
    return hasArg(
      args,
      (t) =>
        longOption(t, '--force') ||
        longOption(t, '--force-with-lease') ||
        longOption(t, '--force-if-includes') ||
        longOption(t, '--delete') ||
        longOption(t, '--mirror') ||
        shortCluster(t, '[fd]') ||
        (t.startsWith(':') && t.length > 1) ||
        t.startsWith('+'),
    );
  }
  if (sub === 'reset') return hasArg(args, (t) => longOption(t, '--hard'));
  if (sub === 'clean') return hasArg(args, (t) => longOption(t, '--force') || shortCluster(t, 'f'));
  return false;
}

function commandDangerous(command: SimpleCommand, line: CommandLine, judge: PathJudge): boolean {
  const name = command.base ?? '';
  const args = command.args;
  const targets = recursiveDeleteTargets(command);
  if (targets && targets.some((t) => outsideOrRoot(t, judge))) return true;
  if (gitDangerous(command)) return true;
  if (
    (name === 'chmod' || name === 'chown') &&
    hasArg(args, (t) => longOption(t, '--recursive') || shortCluster(t, 'R'))
  )
    return true;
  if (name === 'icacls' && hasArg(args, (t) => /^\/t$/i.test(t))) return true;
  if (name === 'takeown' && hasArg(args, (t) => /^\/r$/i.test(t))) return true;
  if (
    [
      'dd',
      'diskutil',
      'format',
      'format-volume',
      'clear-disk',
      'remove-partition',
      'diskpart',
    ].includes(name) ||
    name.startsWith('mkfs')
  )
    return true;
  if (
    ['shutdown', 'reboot', 'stop-computer', 'restart-computer', 'set-executionpolicy'].includes(
      name,
    )
  )
    return true;
  if (name === 'reg' && args[0]?.text.toLowerCase() === 'delete') return true;
  if (
    name === 'kill' &&
    hasArg(args, (t) => t === '-1') &&
    hasArg(args, (t) => /^-(9|KILL|SIGKILL)$/.test(t))
  )
    return true;
  if (name === 'invoke-expression') return true;
  if (name === 'curl' || name === 'wget') return pipedIntoRunner(command, line);
  return publishes(command);
}

/**
 * A later command of the same pipeline is, or unwraps to, a shell or an interpreter
 * (`curl … | sudo sh`, `wget -O- | env bash`; adv-m3 #17).
 */
function pipedIntoRunner(command: SimpleCommand, line: CommandLine): boolean {
  const top = line.commands.find((c) => c === command || expandedOf(c).includes(command));
  if (!top) return false;
  const at = line.commands.indexOf(top);
  return line.commands.some(
    (c, k) =>
      k > at &&
      c.pipeline === top.pipeline &&
      expandedOf(c).some((inner) => PIPE_RUNNERS.test(inner.base ?? '')),
  );
}

const expandedOf = (command: SimpleCommand): SimpleCommand[] => [
  command,
  ...command.inner.flatMap(expandedOf),
];

/** Package publish commands: they add class `publish`. */
export function publishes(command: SimpleCommand): boolean {
  const name = command.base ?? '';
  const first = command.args[0]?.text.toLowerCase() ?? '';
  if ((name === 'npm' || name === 'cargo') && first === 'publish') return true;
  if (name === 'twine' && first === 'upload') return true;
  if (name === 'gem' && first === 'push') return true;
  if (name === 'dotnet' && first === 'nuget' && command.args[1]?.text.toLowerCase() === 'push')
    return true;
  return name === 'publish-module' || name === 'publish-script';
}

export interface DangerResult {
  dangerous: boolean;
  /** A package publish command is in the line (adds class `publish`). */
  publish: boolean;
}

/**
 * A literal argument that names a program of the table starts a command that may run: an unknown
 * program that executes its arguments (`strace rm -rf ~`, `caffeinate git push -f`) never hides
 * one from step 21. Asking for `echo rm -rf ~` in `full-access` is the accepted cost.
 */
function argumentCommands(command: SimpleCommand): SimpleCommand[] {
  const out: SimpleCommand[] = [];
  command.args.forEach((word, k) => {
    if (!word.literal) return;
    const base = word.text.slice(word.text.lastIndexOf('/') + 1);
    if (!DANGEROUS_NAMES.has(base)) return;
    out.push({
      ...command,
      program: word,
      name: word.text,
      base,
      args: command.args.slice(k + 1),
      inner: [],
    });
  });
  return out;
}

/** `npm publish`, `twine upload` … named by an opaque line's words (adds class `publish`). */
const PUBLISH_WORDS: readonly (readonly string[])[] = [
  ['npm', 'publish'],
  ['pnpm', 'publish'],
  ['yarn', 'publish'],
  ['cargo', 'publish'],
  ['twine', 'upload'],
  ['gem', 'push'],
  ['nuget', 'push'],
  ['publish-module'],
  ['publish-script'],
];

/** The `-c` string of a lone `sh -c '…'` line (§5.7.1 exact argv), parsed like any line. */
function commandStringOf(line: CommandLine): CommandLine | null {
  const argv = line.exactArgv;
  const shell = line.commands[0]?.base ?? '';
  if (!argv || line.target !== 'posix' || !POSIX_SHELLS.has(shell)) return null;
  const flag = argv.findIndex((a, k) => k > 0 && /^-[A-Za-z]*c[A-Za-z]*$/.test(a));
  const text = flag < 0 ? undefined : argv[flag + 1];
  return text === undefined ? null : parseCommandLine(text, 'posix');
}

export function dangerousCommand(line: CommandLine, judge: PathJudge): DangerResult {
  const commands = expandedCommands(line);
  let publish = commands.some(publishes);
  const inner = commandStringOf(line);
  if (line.opaque) {
    publish ||= PUBLISH_WORDS.some((pair) => pair.every((w) => line.words.includes(w)));
    // An opaque line counts as matching (adv-m3 round 2 N2, N5, N6): what it runs cannot be
    // read. A lone exact-argv command (§5.7.1) is judged instead by its parsed `sh -c` string,
    // its unwrapped inner commands, or else the words of its arguments (`python3 -c '…rm…'`),
    // so the full-argv rule "Always allow" proposes can still be offered and match.
    if (!line.exactArgv) return { dangerous: true, publish };
    if (inner) {
      if (inner.opaque || dangerousCommand(inner, judge).dangerous)
        return { dangerous: true, publish };
    } else {
      const top = line.commands[0];
      const argWords = (top?.args ?? []).flatMap((w) => lineWords(w.text, line.target));
      if (top?.inner.length === 0 && argWords.some((w) => DANGEROUS_NAMES.has(w)))
        return { dangerous: true, publish };
    }
  }
  const dangerous = commands.some(
    (c) =>
      commandDangerous(c, line, judge) ||
      argumentCommands(c).some((arg) => commandDangerous(arg, line, judge)),
  );
  return { dangerous, publish };
}

/** Step 17: `git config` setting, adding, replacing or unsetting a key, or `-e`; or `> .git/…`. */
export function writesGitConfig(line: CommandLine, judge: PathJudge): boolean {
  for (const command of expandedCommands(line)) {
    const git = gitSubcommand(command);
    if (git?.sub === 'config') {
      const args = git.args;
      if (
        hasArg(
          args,
          (t) =>
            [
              '--add',
              '--replace-all',
              '--unset',
              '--unset-all',
              '-e',
              '--edit',
              '--rename-section',
              '--remove-section',
            ].includes(t) || /^(set|unset|edit|rename-section|remove-section)$/.test(t),
        )
      )
        return true;
      const positional = args.filter((a) => !a.text.startsWith('-'));
      if (positional.length >= 2) return true;
    }
    for (const redirect of command.redirects) {
      if (redirect.op === '<' || redirect.op === '2>&1' || !redirect.target) continue;
      const target = redirect.target;
      if (hasGitComponent(target.text)) return true;
      if (target.literal && judge.insideGit(judge.resolve(target.text))) return true;
    }
  }
  return false;
}
