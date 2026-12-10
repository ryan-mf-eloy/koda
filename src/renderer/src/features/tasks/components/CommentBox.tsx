import { ArrowUp } from 'lucide-react';
import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent } from '@/domain';
import { IconButton, Kbd } from '@/design-system/primitives';
import { MentionTextarea } from './MentionTextarea';

export interface CommentBoxProps {
  onSubmit: (text: string) => void;
  /** Who `@` can mention. */
  agents: Agent[];
}

/**
 * "Comment or tell the agent what to do…" — Enter sends, Shift+Enter breaks the line, `@` mentions
 * an agent.
 */
export function CommentBox({ onSubmit, agents }: CommentBoxProps) {
  const { t } = useTranslation('tasks');
  const [text, setText] = useState('');

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    const value = text.trim();
    if (!value) return;
    onSubmit(value);
    setText('');
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  return (
    <form
      onSubmit={send}
      className="flex w-full flex-col gap-1 rounded-lg border border-line bg-surface p-1.5 focus-within:border-line-strong"
    >
      <MentionTextarea
        value={text}
        onValueChange={setText}
        agents={agents}
        placement="above"
        onKeyDown={onKeyDown}
        placeholder={t('activity.placeholder')}
        aria-label={t('activity.placeholder')}
        autoGrow
        minRows={1}
        maxRows={6}
        className="border-0 bg-transparent px-1.5 py-1 shadow-none hover:border-0 focus-visible:outline-none focus-visible:ring-0 focus-within:ring-0"
      />
      <div className="flex items-center justify-between pl-1.5">
        <span className="text-2xs text-fg-faint">
          <Kbd keys={['enter']} bare /> {t('activity.toSend')}
        </span>
        <IconButton
          type="submit"
          label={t('activity.send')}
          size="sm"
          variant="primary"
          disabled={!text.trim()}
        >
          <ArrowUp strokeWidth={1.75} />
        </IconButton>
      </div>
    </form>
  );
}
