import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';

export interface TaskTitleEditorProps {
  value: string;
  onCommit: (value: string) => void;
  className?: string;
}

/** Title that edits in place; Enter or blur saves, Esc reverts. */
export function TaskTitleEditor({ value, onCommit, className }: TaskTitleEditorProps) {
  const { t } = useTranslation('tasks');
  const [draft, setDraft] = useState(value);
  const [source, setSource] = useState(value);
  if (source !== value) {
    setSource(value);
    setDraft(value);
  }

  const commit = () => {
    const next = draft.trim();
    if (next && next !== value) onCommit(next);
    else setDraft(value);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setDraft(value);
      event.currentTarget.blur();
    }
  };

  return (
    <textarea
      aria-label={t('fields.title')}
      value={draft}
      rows={1}
      onChange={(event) => setDraft(event.target.value.replace(/\n/g, ' '))}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={cn(
        'field-sizing-content w-full resize-none rounded-md bg-transparent px-1.5 py-1 text-lg leading-6 font-medium text-fg outline-none',
        'transition-colors duration-(--duration-fast) hover:bg-hover focus:bg-hover',
        className,
      )}
    />
  );
}
