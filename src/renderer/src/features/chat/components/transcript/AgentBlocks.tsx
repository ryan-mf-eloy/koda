import type { Message } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useChatStore } from '../model';
import { BlockRenderer } from '../blocks';
import { useChat } from '../chat-context';
import { StreamingText } from './StreamingText';

export interface AgentBlocksProps {
  message: Message;
  agentId?: string;
  streaming: boolean;
  className?: string;
}

/** An agent message's blocks. Channel text sits in a soft bubble; streaming text gets a caret. */
export function AgentBlocks({ message, agentId, streaming, className }: AgentBlocksProps) {
  const { conversation } = useChat();
  const updateBlock = useChatStore((state) => state.updateBlock);
  const bubble = conversation.kind === 'channel';
  const lastIndex = message.blocks.length - 1;

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {message.blocks.map((block, index) => {
        if (block.type === 'text' && streaming && index === lastIndex) {
          return (
            <div
              key={index}
              className={cn(bubble && 'w-fit max-w-full rounded-bubble bg-surface px-3.5 py-2')}
            >
              <StreamingText text={block.markdown} />
            </div>
          );
        }
        const rendered = (
          <BlockRenderer
            block={block}
            context={{ conversationId: conversation.id, agentId }}
            onChange={(next) => updateBlock(conversation.id, message.id, index, next)}
          />
        );
        if (block.type === 'text' && bubble) {
          return (
            <div key={index} className="w-fit max-w-full rounded-bubble bg-surface px-3.5 py-2">
              {rendered}
            </div>
          );
        }
        return <div key={index}>{rendered}</div>;
      })}
    </div>
  );
}
