import type { Agent, Conversation, ToolCall } from '@/domain';
import type { ReplyScript } from '../store/chat-store';
import { mentionedAgents } from './mentions';

/**
 * Picks which agent answers: an @mentioned member first, then any @mentioned agent (it has just
 * been brought into the conversation), then the lead, then the first member.
 */
export function respondingAgent(conversation: Conversation, agents: Agent[], text: string): string {
  const mentioned = mentionedAgents(text, agents);
  const member = mentioned.find((agent) => conversation.agentIds.includes(agent.id));
  return (
    member?.id ??
    mentioned[0]?.id ??
    conversation.leadAgentId ??
    conversation.agentIds[0] ??
    agents[0]?.id ??
    'nova'
  );
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

const chatReplies = [
  "On it. Here's the short version: the launch is still on track for Friday at 10:00, the pricing PR is the only open item, and Rune expects to land the last fix this afternoon. I'll post here the moment anything changes.",
  "Got it. I'll take care of this today and keep it small. You'll see the result in this conversation, with anything that needs your call at the top so you don't have to scroll.",
  "Makes sense. My suggestion: ship it behind the flag, watch the error rate for the first hour, then open it to everyone. If that works for you, I'll line it up with the rest of Friday's plan.",
];

const sessionReplies = [
  'Done. The change is small and covered by the existing tests, which all pass. I left the diff in the worktree so you can review it before I commit.',
  'Fixed. The validator now runs before the promo is applied, and I added two tests for the edge cases you mentioned. Everything is green locally.',
];

let callIds = 0;
function call(
  kind: ToolCall['kind'],
  label: string,
  target: string,
  extra: Partial<ToolCall> = {},
): ToolCall {
  return { id: `live-call-${++callIds}`, kind, label, target, status: 'done', ...extra };
}

/** A believable canned answer for the simulated agent. */
export function cannedReply(
  conversation: Conversation,
  agents: Agent[],
  text: string,
): ReplyScript {
  const agentId = respondingAgent(conversation, agents, text);
  const pick = hash(text);

  if (text.trim().startsWith('/remember')) {
    const fact = text.replace('/remember', '').trim() || 'Your preference';
    return {
      agentId,
      text: "Saved. I'll use this from now on in every conversation.",
      after: [{ type: 'memory', text: fact }],
    };
  }

  if (conversation.kind === 'session') {
    return {
      agentId,
      text: sessionReplies[pick % sessionReplies.length] ?? '',
      calls: [
        call('search', 'Searched', 'applyPromo'),
        call('read', 'Read', 'src/checkout/promo.ts'),
        call('edit', 'Edited', 'src/checkout/promo.ts', { added: 6, removed: 2 }),
        call('run', 'Ran', 'pnpm test checkout', { output: '✓ 54 passed (3.2s)' }),
      ],
    };
  }

  return { agentId, text: chatReplies[pick % chatReplies.length] ?? '' };
}

/** What the simulated dictation "hears". */
export const voiceTranscript =
  "Can you give me a quick rundown of what's left before Friday's launch?";
