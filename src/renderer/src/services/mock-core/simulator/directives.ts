import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { MessageEntity } from '@koda/contracts/entities/message';
import type { RunView } from '@koda/contracts/entities/session';
import type { DecisionExplain, ReasonCode } from '@koda/contracts/entities/guardrails';
import type { MockState } from '../state';
import { explain } from '../decisions';
import { fail } from '../kernel';
import { remember } from './remember';
import type { RunSimDeps } from './runs';
import type { ConversationLog } from './sessions';

export type Directive = { kind: 'remember' };

function command(text: string) {
  const match = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!match) return;
  return { name: match[1], argument: match[2]?.trim() };
}

export function directiveFor(text: string): Directive | undefined {
  const cmd = command(text);
  if (cmd?.name !== 'remember') return;
  if (!cmd.argument || cmd.argument.length > 4000) fail('memory.invalid');
  return { kind: 'remember' };
}

type Mode = RunView['permissionMode'];
const modes: readonly Mode[] = ['plan', 'ask', 'auto-edit', 'full-access'];
export function restrictedMode(...limits: (Mode | null)[]): Mode {
  return modes.find((mode) => limits.includes(mode)) ?? 'plan';
}

export function memoryDecision(
  state: MockState,
  run: RunView,
  check: DecisionExplain,
): DecisionExplain {
  if (check.decision === 'deny') return check;
  const agent = state.agent(run.agentId);
  const mode = restrictedMode(
    run.permissionMode,
    agent.permissions.mode,
    state.conversation(run.conversationId).permissionMode,
  );
  if (!agent.memoryEnabled || mode === 'plan')
    return {
      decision: 'deny',
      reasons: [mode === 'plan' ? 'mode_plan' : 'not_exposed'],
      alwaysOffered: false,
    };
  const reasons: ReasonCode[] = check.decision === 'ask' ? [...check.reasons] : [];
  if (mode === 'ask') reasons.push('mode_ask');
  if (run.sessionTaint !== 'clean') reasons.push('tainted_persistent');
  return reasons.length ? { ...check, decision: 'ask', reasons, alwaysOffered: false } : check;
}

/** Re-read the initiating message. The queue never owns a copy of a memory or a skill body. */
export function applyDirective(
  deps: RunSimDeps,
  log: ConversationLog,
  run: RunView,
  messageId: MessageEntity['id'] | undefined,
  directive: Directive,
  previous: ReasonCode[] = [],
): MessageBlockEntity | undefined {
  const { state } = deps;
  const input = log.messages.find(
    (row) => row.sessionId === run.sessionId && row.message.id === run.inputMessageId,
  )?.message;
  if (
    !input ||
    input.author.kind !== 'user' ||
    input.branch === 'rewound' ||
    (input.status !== undefined && input.status !== 'complete') ||
    !messageId
  )
    fail('guardrail.denied');
  const first = input.blocks[0];
  const cmd = first?.type === 'text' ? command(first.markdown) : undefined;
  if (directive.kind === 'remember' && cmd?.name === 'remember' && cmd.argument) {
    const current = memoryDecision(
      state,
      run,
      explain(state, { name: 'remember', agentId: run.agentId, args: {} }, false),
    );
    if (current.decision === 'deny') fail('guardrail.denied');
    const reasons = [
      ...new Set([...previous, ...(current.decision === 'ask' ? current.reasons : [])]),
    ];
    return remember({ deps, log, run, messageId, reasons }, cmd.argument);
  }
  fail('guardrail.denied');
}
