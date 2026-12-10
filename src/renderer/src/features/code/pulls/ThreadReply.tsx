import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, Button, Textarea } from '@/design-system/primitives';

export interface ThreadReplyProps {
  userName: string;
  onSubmit: (body: string) => void;
}

/** Collapsed "Reply…" field that expands into a small composer. */
export function ThreadReply({ userName, onSubmit }: ThreadReplyProps) {
  const { t } = useTranslation('code');
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-control-md w-full items-center gap-2 rounded-md border border-line bg-canvas px-2 text-left text-sm text-fg-faint hover:border-line-strong"
      >
        <Avatar name={userName} size="xs" />
        {t('review.replyPlaceholder')}
      </button>
    );
  }
  const submit = () => {
    if (!body.trim()) return;
    onSubmit(body.trim());
    setBody('');
    setOpen(false);
  };
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        autoFocus
        autoGrow
        minRows={2}
        value={body}
        aria-label={t('review.reply')}
        placeholder={t('review.replyPlaceholder')}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
          if (event.key === 'Escape') setOpen(false);
        }}
      />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          {t('common:actions.cancel')}
        </Button>
        <Button size="sm" variant="primary" disabled={!body.trim()} onClick={submit}>
          {t('review.reply')}
        </Button>
      </div>
    </div>
  );
}
