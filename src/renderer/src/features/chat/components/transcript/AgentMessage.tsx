import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentAvatar } from '@/design-system/mascots';
import type { Agent, Message } from '@/domain';
import { formatTime } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { useHueText } from '../model';
import { AgentBlocks } from './AgentBlocks';
import { MessageToolbar } from './MessageToolbar';
import { ReactionBar } from './ReactionBar';
import { ReplyReference } from './ReplyReference';

export interface AgentMessageProps {
  message: Message;
  agent?: Agent;
  /** First message of a group: avatar, name and time. */
  showHeader: boolean;
  streaming: boolean;
}

/** An agent's message: avatar in a 40px gutter, name in the agent's hue, then open blocks. */
export const AgentMessage = memo(function AgentMessage({
  message,
  agent,
  showHeader,
  streaming,
}: AgentMessageProps) {
  const { t, i18n } = useTranslation('chat');
  const color = useHueText(agent?.mascot.hue);
  const time = formatTime(message.createdAt, i18n.language);
  const name = agent?.name ?? t('transcript.unknownAgent');

  return (
    <article
      data-message-id={message.id}
      aria-label={t('transcript.messageFrom', { name, time })}
      className={cn(
        'group/message relative -mx-2 rounded-lg px-2',
        showHeader ? 'pt-1.5 pb-1' : 'py-1',
      )}
    >
      {message.replyToId ? (
        <div className="pl-10">
          <ReplyReference messageId={message.replyToId} />
        </div>
      ) : null}
      <div className="flex">
        <div className="flex w-10 shrink-0 justify-start">
          {showHeader && agent ? (
            <AgentAvatar
              agent={{ ...agent, mood: streaming ? 'speaking' : 'idle' }}
              size="md"
              showStatus={false}
              animated={streaming}
              label={null}
            />
          ) : (
            <time
              dateTime={message.createdAt}
              className="pt-0.5 text-2xs text-fg-faint tabular opacity-0 transition-opacity duration-(--duration-fast) group-hover/message:opacity-100"
            >
              {time.replace(/\s?[AP]M$/i, '')}
            </time>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {showHeader ? (
            <div className="flex h-5 items-baseline gap-2">
              <span className="text-sm font-medium" style={{ color }}>
                {name}
              </span>
              <time dateTime={message.createdAt} className="text-xs text-fg-muted tabular">
                {time}
              </time>
            </div>
          ) : null}
          <AgentBlocks
            message={message}
            agentId={agent?.id}
            streaming={streaming}
            className={showHeader ? 'mt-1' : undefined}
          />
          <ReactionBar message={message} />
        </div>
      </div>
      {!streaming ? <MessageToolbar message={message} /> : null}
    </article>
  );
});
