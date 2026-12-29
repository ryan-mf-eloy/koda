import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { useCommand } from '@/services';

export type NotificationEvent = 'needsYou' | 'finished' | 'failed' | 'mentions';

/**
 * "Preview" asks the Core for a real notification of the system (`notifications.test`), so the
 * person sees what they will get. Without a desktop shell the answer says so.
 */
export function useNotificationPreview() {
  const { t } = useTranslation('settings');
  const { run, state, error } = useCommand('notifications.test');
  const text =
    state === 'error'
      ? error?.code === 'core.no_host'
        ? t('preview.noSystem')
        : t('preview.failed')
      : state === 'saved'
        ? t('preview.sent')
        : undefined;
  return {
    pending: state === 'pending',
    send: (kind: NotificationEvent) => void run({ kind }),
    /** The last answer, for everybody to hear. */
    answer: (
      <p role="status" className="px-1 text-xs text-fg-muted empty:hidden">
        {text}
      </p>
    ),
  };
}

export function PreviewButton({
  rowId,
  disabled,
  onClick,
}: {
  rowId: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation('settings');
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={disabled}
      aria-label={t('actions.previewOf', { name: t(`rows.${rowId}.label`) })}
      onClick={onClick}
    >
      {t('actions.preview')}
    </Button>
  );
}
