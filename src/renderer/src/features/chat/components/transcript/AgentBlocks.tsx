import type { Agent, Message } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useChatStore } from '../model';
import { BlockRenderer } from '../blocks';
import { useChat } from '../chat-context';
import { StreamingText } from './StreamingText';

export interface AgentBlocksProps {
  message: Message;
  agent?: Agent;
  streaming: boolean;
  className?: string;
}

/** An agent message's blocks as open content (no bubble); streaming text gets a caret. */
export function AgentBlocks({ message, agent, streaming, className }: AgentBlocksProps) {
  const { conversation } = useChat();
  const updateBlock = useChatStore((state) => state.updateBlock);
  const lastIndex = message.blocks.length - 1;
  const context = { conversationId: conversation.id, agentId: agent?.id, mascot: agent?.mascot };

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {message.blocks.map((block, index) => {
        if (block.type === 'text' && streaming && index === lastIndex) {
          return <StreamingText key={index} text={block.markdown} />;
        }
        return (
          <div key={index} className="min-w-0">
            <BlockRenderer
              block={block}
              context={context}
              onChange={(next) => updateBlock(conversation.id, message.id, index, next)}
            />
          </div>
        );
      })}
    </div>
  );
}
