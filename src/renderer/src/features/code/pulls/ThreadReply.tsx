import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, Button, Textarea } from '@/design-system/primitives';

export interface ThreadReplyProps {
  userName: string;
  onSubmit: (body: string) => Promise<boolean>;
}

/** Collapsed "Reply…" field that expands into a small composer. */
export function ThreadReply({ userName, onSubmit }: ThreadReplyProps) {
  const { t } = useTranslation('code');
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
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
  async function submit() {
    if (busy || !body.trim()) return;
    setBusy(true);
    if (await onSubmit(body.trim())) {
      setBody('');
      setOpen(false);
    }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-2">
      <Textarea
        autoFocus
        autoGrow
        minRows={2}
        value={body}
        disabled={busy}
        maxLength={131072}
        aria-label={t('review.reply')}
        placeholder={t('review.replyPlaceholder')}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            void submit();
          }
          if (event.key === 'Escape') setOpen(false);
        }}
      />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
          {t('common:actions.cancel')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!body.trim()}
          loading={busy}
          onClick={() => void submit()}
        >
          {t('review.reply')}
        </Button>
      </div>
    </div>
  );
}
