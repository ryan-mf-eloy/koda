import type { Agent, Message } from '@/domain';
import { messageSession } from '@/features/providers';
import { approvalFacts } from '@/shared/lib/approval-facts';
import { cn } from '@/shared/lib/cn';
import { useChatStore, answerDecision, canAnswer, canUndo, submitForm } from '../model';
import { BlockRenderer, type BlockAnswers } from '../blocks';
import { useChat } from '../chat-context';
import { StreamingText } from './StreamingText';

/** Decisions and forms in the transcript answer through the Core, as the pending card does. */
const answers: BlockAnswers = {
  decide: answerDecision,
  submit: submitForm,
  canAnswer,
  undoable: canUndo,
  expiresAt: (id) => approvalFacts(id)?.expiresAt,
};

export interface AgentBlocksProps {
  message: Message;
  agent?: Agent;
  streaming: boolean;
  className?: string;
}

/** An agent message's blocks as open content (no bubble); streaming text gets a caret. */
export function AgentBlocks({ message, agent, streaming, className }: AgentBlocksProps) {
  const { conversation, readOnly } = useChat();
  const active = useChatStore((state) => state.chats[conversation.id]?.asOf?.sessionId);
  const lastIndex = message.blocks.length - 1;
  const context = {
    conversationId: conversation.id,
    messageId: message.id,
    sessionId: messageSession(message) ?? (!readOnly && streaming ? active : undefined),
    agentId: agent?.id,
    mascot: agent?.mascot,
    answers: readOnly ? undefined : answers,
  };

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {message.blocks.map((block, index) => {
        if (block.type === 'text' && streaming && index === lastIndex) {
          return <StreamingText key={index} text={block.markdown} />;
        }
        if (readOnly && (block.type === 'decision' || block.type === 'form')) {
          return (
            <fieldset key={index} disabled className="min-w-0">
              <BlockRenderer block={block} context={context} />
            </fieldset>
          );
        }
        return (
          <div key={index} className="min-w-0">
            <BlockRenderer block={block} context={context} />
          </div>
        );
      })}
    </div>
  );
}
