import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, Button, Textarea } from '@/design-system/primitives';

export interface NoteComposerProps {
  userName: string;
  line: number;
  onSubmit: (body: string) => void;
  onCancel: () => void;
}

/** Inline form for a new review note. ⌘↵ saves, Esc cancels. */
export function NoteComposer({ userName, line, onSubmit, onCancel }: NoteComposerProps) {
  const { t } = useTranslation('code');
  const [body, setBody] = useState('');
  const submit = () => {
    if (body.trim()) onSubmit(body.trim());
  };
  return (
    <div className="flex animate-fade-up gap-2.5 rounded-lg border border-line-strong bg-surface p-3 font-sans shadow-sm">
      <Avatar name={userName} size="sm" className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Textarea
          autoFocus
          autoGrow
          minRows={2}
          maxRows={8}
          value={body}
          aria-label={t('notes.label', { line })}
          placeholder={t('notes.placeholder')}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
            if (event.key === 'Escape') onCancel();
          }}
        />
        <div className="flex items-center justify-end gap-1.5">
          <span className="mr-auto text-xs text-fg-muted">{t('notes.onLine', { line })}</span>
          <Button size="sm" variant="ghost" onClick={onCancel}>
            {t('common:actions.cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={!body.trim()}
            onClick={submit}
            kbd={['mod', 'Enter']}
          >
            {t('notes.add')}
          </Button>
        </div>
      </div>
    </div>
  );
}
