import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Message, MessageBlock } from '@/domain';
import { formatTime } from '@/shared/lib/format';
import { BlockRenderer } from '../blocks';
import { useChat } from '../chat-context';
import { AttachmentChip } from '../composer/AttachmentChip';
import { MessageToolbar } from './MessageToolbar';
import { ReactionBar } from './ReactionBar';
import { ReplyReference } from './ReplyReference';

/**
 * Text sits in the bubble; cards (voice notes, files, links…) already have their own surface and
 * stand on their own, so a card is never boxed inside the bubble.
 */
function segments(blocks: MessageBlock[]): { bubble: boolean; blocks: MessageBlock[] }[] {
  const result: { bubble: boolean; blocks: MessageBlock[] }[] = [];
  for (const block of blocks) {
    const bubble = block.type === 'text';
    const last = result.at(-1);
    if (last && last.bubble === bubble) last.blocks.push(block);
    else result.push({ bubble, blocks: [block] });
  }
  return result;
}

export interface UserMessageProps {
  message: Message;
}

/** Your message: right-aligned bubble, attachments as chips above it. */
export const UserMessage = memo(function UserMessage({ message }: UserMessageProps) {
  const { t, i18n } = useTranslation('chat');
  const { conversation } = useChat();
  const time = formatTime(message.createdAt, i18n.language);

  return (
    <article
      data-message-id={message.id}
      aria-label={t('transcript.messageFromYou', { time })}
      className="group/message relative -mx-2 flex w-[calc(100%+1rem)] flex-col items-end rounded-lg px-2 py-1"
    >
      {message.replyToId ? <ReplyReference messageId={message.replyToId} /> : null}
      {message.attachments?.length ? (
        <div className="mb-1.5 flex max-w-[80%] flex-wrap justify-end gap-1.5">
          {message.attachments.map((attachment) => (
            <AttachmentChip key={attachment.name} attachment={attachment} />
          ))}
        </div>
      ) : null}
      <div className="flex max-w-[80%] items-end gap-2">
        <time
          dateTime={message.createdAt}
          className="mb-2.5 shrink-0 text-2xs text-fg-muted tabular opacity-0 transition-opacity duration-(--duration-fast) group-hover/message:opacity-100"
        >
          {time}
        </time>
        {message.blocks.length ? (
          <div className="flex min-w-0 flex-col items-end gap-1.5">
            {segments(message.blocks).map((segment, index) =>
              segment.bubble ? (
                <div key={index} className="min-w-0 rounded-bubble bg-raised px-4 py-2.5 text-fg">
                  {segment.blocks.map((block, blockIndex) => (
                    <BlockRenderer
                      key={blockIndex}
                      block={block}
                      context={{ conversationId: conversation.id }}
                    />
                  ))}
                </div>
              ) : (
                segment.blocks.map((block, blockIndex) => (
                  <div key={`${index}-${blockIndex}`} className="flex w-full min-w-0 justify-end">
                    <BlockRenderer block={block} context={{ conversationId: conversation.id }} />
                  </div>
                ))
              ),
            )}
          </div>
        ) : null}
      </div>
      <ReactionBar message={message} align="end" />
      <MessageToolbar message={message} />
    </article>
  );
});
