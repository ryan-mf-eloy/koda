import { useTranslation } from 'react-i18next';
import type { Message } from '@/domain';
import { messageText } from '../model';
import { useChat } from '../chat-context';

export interface SystemMessageProps {
  message: Message;
}

/** Quiet centred notice ("Nova joined #launch", "Nova was brought into this chat"). */
export function SystemMessage({ message }: SystemMessageProps) {
  const { t } = useTranslation('chat');
  const { agentById } = useChat();
  const notice = message.notice;
  const text =
    notice?.kind === 'agent-joined'
      ? t('transcript.broughtIn', {
          name: agentById(notice.agentId)?.name ?? t('transcript.unknownAgent'),
        })
      : messageText(message);
  return (
    <p data-message-id={message.id} className="text-center text-xs text-fg-muted">
      {text}
    </p>
  );
}
