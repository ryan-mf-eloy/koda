import type { ReasonCode, RuleFields } from '@koda/contracts/entities/guardrails';
import type { Id } from '@koda/contracts/ids';
import { isWrapperProgram } from '../argv/wrappers';
import type { Analysis } from '../decide/analyse';
import type { CallFacts } from '../decide/types';
import { components } from '../paths/scope';

/**
 * The narrowest rule "Always allow" proposes (L09 §5.7.1): a sensitive read → a `path` read rule
 * of that file; a send → its `recipient`; a command → program + first positional argument with
 * `rest: 'any'` (wrappers: the full argv, `rest: 'none'`); a file write → `dir/**`; other tools →
 * `tool`. Null when no rule can express the call (an opaque line, several commands, `shell` as a
 * tool): then "Always allow" is not offered.
 */

const dirOf = (path: string): string => {
  const parts = components(path);
  parts.pop();
  const drive = /^[A-Za-z]:/.test(path);
  return drive ? parts.join('/') : `/${parts.join('/')}`;
};

function commandRule(a: Analysis, agentId: Id<'agt'> | null): RuleFields | null {
  const line = a.line;
  const command = line?.commands[0];
  if (line?.exactArgv && command?.program) {
    const [program = '', ...args] = line.exactArgv;
    return { agentId, effect: 'allow', matcher: { kind: 'command', program, args, rest: 'none' } };
  }
  if (!line || line.opaque || line.commands.length !== 1 || !command?.program || !command.base)
    return null;
  if (command.assignments.length > 0 || command.redirects.length > 0) return null;
  if (!command.program.literal || command.args.some((w) => !w.literal)) return null;
  const program = command.program.text;
  const argv = command.args.map((w) => w.text);
  const firstPositional = argv.findIndex((arg) => !arg.startsWith('-'));
  // Wrappers, and a command with no positional argument (`python3 --version`), get exactly the
  // approved argv: `{ program, args: [], rest: 'any' }` would allow the whole program (adv-m3 #14).
  if (isWrapperProgram(command.base) || firstPositional < 0) {
    return {
      agentId,
      effect: 'allow',
      matcher: { kind: 'command', program, args: argv, rest: 'none' },
    };
  }
  const args = argv.slice(0, firstPositional + 1);
  return { agentId, effect: 'allow', matcher: { kind: 'command', program, args, rest: 'any' } };
}

export function proposeRule(
  call: CallFacts,
  a: Analysis,
  reasons: readonly ReasonCode[],
  agentId: Id<'agt'> | null,
  dynamicClasses: boolean,
  /** Sensitive read targets no read rule covers yet; one rule can cover only one of them. */
  uncoveredSensitive: readonly string[],
): RuleFields | null {
  if (reasons.includes('sensitive_file')) {
    const [file] = uncoveredSensitive;
    return file && uncoveredSensitive.length === 1 && !a.scanFound
      ? { agentId, effect: 'allow', matcher: { kind: 'path', glob: file, access: 'read' } }
      : null;
  }
  if (call.recipient && reasons.includes('new_recipient')) {
    return { agentId, effect: 'allow', matcher: { kind: 'recipient', ...call.recipient } };
  }
  if (a.line) return commandRule(a, agentId);
  const writes = a.paths.filter((p) => p.access !== 'read');
  // No rule can allow a delete (a `write` path rule never does), so none is proposed for one.
  if (writes.some((p) => p.access === 'delete')) return null;
  if (call.fileTool && writes.length > 0) {
    const dirs = new Set(writes.map((p) => dirOf(p.path)));
    if (dirs.size !== 1) return null;
    const [dir] = [...dirs];
    return {
      agentId,
      effect: 'allow',
      matcher: { kind: 'path', glob: `${dir}/**`, access: 'write' },
    };
  }
  if (call.toolName === 'shell' || dynamicClasses) return null;
  return { agentId, effect: 'allow', matcher: { kind: 'tool' }, toolName: call.toolName };
}
