import type { Message } from '@/domain';
import { messageText } from '../model';

export interface SystemMessageProps {
  message: Message;
}

/** Quiet centred notice ("Nova joined #launch"). */
export function SystemMessage({ message }: SystemMessageProps) {
  return (
    <p data-message-id={message.id} className="text-center text-xs text-fg-muted">
      {messageText(message)}
    </p>
  );
}
