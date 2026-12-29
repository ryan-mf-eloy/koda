import type { CallFacts } from '../decide/types';
import type { IntegrationDecision, RunPolicyFacts } from '../ports';

const recordWrites = new Set(['remember', 'forget_memory', 'create_skill', 'revise_skill']);
export function protectRecord(
  call: CallFacts,
  facts: RunPolicyFacts,
  args: Readonly<Record<string, unknown>>,
) {
  const external = facts.instructionSource === 'external';
  const global = call.toolName === 'create_skill' && args.scope === 'global';
  if (global || (external && recordWrites.has(call.toolName))) {
    call.protectedRecord = { reason: 'protected_record', external, global };
  }
}
export function integrationCall(
  call: CallFacts,
  decision: IntegrationDecision | null,
  facts: RunPolicyFacts,
) {
  if (!decision || decision.grant.access === 'off') {
    call.notExposed = true;
    return;
  }
  const external = facts.instructionSource === 'external';
  const read = call.classes.every((c) => c === 'network' || c === 'read');
  const reply =
    decision.replyInPlace === true &&
    call.classes.includes('send') &&
    call.classes.every((c) => ['read', 'write', 'send', 'network'].includes(c));
  call.grantBorrowed = decision.borrowed === true;
  call.externalRead = external && read;
  call.replyInPlace = reply;
  call.preauthorisedSend = reply;
  call.recipient = decision.recipient ?? call.recipient;
  call.urls = [...new Set([...call.urls, ...(decision.urls ?? [])])];
}
