import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { spring } from '@/design-system/tokens';
import type { Message } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { useChatStore } from '../model';
import { useChat } from '../chat-context';

export interface ReactionBarProps {
  message: Message;
  align?: 'start' | 'end';
}

/** Reaction pills under a message. Clicking toggles yours with a small spring pop. */
export function ReactionBar({ message, align = 'start' }: ReactionBarProps) {
  const { t } = useTranslation('chat');
  const { conversation } = useChat();
  const toggle = useChatStore((state) => state.toggleReaction);
  const reduced = useReducedMotion();
  if (!message.reactions?.length) return null;

  return (
    <div className={cn('mt-1.5 flex flex-wrap gap-1', align === 'end' && 'justify-end')}>
      {message.reactions.map((reaction) => (
        <motion.button
          key={reaction.emoji}
          type="button"
          aria-pressed={reaction.mine}
          aria-label={t('reactions.label', { emoji: reaction.emoji, count: reaction.count })}
          onClick={() => toggle(conversation.id, message.id, reaction.emoji)}
          initial={reduced ? false : { scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          whileTap={reduced ? undefined : { scale: 0.88 }}
          transition={spring.snappy}
          className={cn(
            'flex h-6 items-center gap-1 rounded-full px-2 text-xs tabular transition-colors duration-(--duration-fast)',
            reaction.mine
              ? 'bg-selected font-medium text-fg ring-1 ring-line-strong ring-inset'
              : 'bg-hover text-fg-secondary hover:bg-active',
          )}
        >
          <span aria-hidden>{reaction.emoji}</span>
          <motion.span
            key={reaction.count}
            initial={reduced ? false : { y: -4, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={spring.snappy}
          >
            {reaction.count}
          </motion.span>
        </motion.button>
      ))}
    </div>
  );
}
