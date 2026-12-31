import type { Agent, Message } from '@/domain';
import { approvalFacts } from '@/shared/lib/approval-facts';
import { cn } from '@/shared/lib/cn';
import {
  useChatStore,
  answerDecision,
  canAnswer,
  cancelOf,
  canUndo,
  retryMessage,
  submitForm,
} from '../model';
import { BlockRenderer, type BlockAnswers } from '../blocks';
import { useChat } from '../chat-context';
import { StreamingText } from './StreamingText';

/** Decisions and forms in the transcript answer through the Core, as the pending card does. */
const answers: BlockAnswers = {
  decide: answerDecision,
  submit: submitForm,
  cancelOf,
  canAnswer,
  undoable: canUndo,
  expiresAt: (id) => approvalFacts(id)?.expiresAt,
};

export interface AgentBlocksProps {
  message: Message;
  agent?: Agent;
  streaming: boolean;
  /** An earlier version of the answer: it can be read, and nothing in it can be answered. */
  past?: boolean;
  className?: string;
}

/** An agent message's blocks as open content (no bubble); streaming text gets a caret. */
export function AgentBlocks({
  message,
  agent,
  streaming,
  past = false,
  className,
}: AgentBlocksProps) {
  const { conversation, ...chat } = useChat();
  const readOnly = chat.readOnly || past;
  const active = useChatStore((state) => state.chats[conversation.id]?.asOf?.sessionId);
  // An older answer is retried from its toolbar, which first says that what follows goes with it.
  const canRetry = useChatStore((state) => {
    const chat = state.chats[conversation.id];
    return !readOnly && !!chat && !chat.busy && chat.messages.at(-1)?.id === message.id;
  });
  const lastIndex = message.blocks.length - 1;
  const context = {
    conversationId: conversation.id,
    messageId: message.id,
    sessionId: message.sessionId ?? (!readOnly && streaming ? active : undefined),
    agentId: agent?.id,
    mascot: agent?.mascot,
    retry: canRetry ? async () => (await retryMessage(message.id)) !== undefined : undefined,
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
