import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { useQuery } from '@/services';
import { translateMessage } from '@/shared/i18n/translate-message';

export interface SourceNoticeProps {
  error: ReturnType<typeof useQuery>['error'];
  /** What the failure means here, before its reason. */
  text?: string;
  onRetry?: () => void;
}

/** A read of the tracker that failed: its reason, and another try. */
export function SourceNotice({ error, text, onRetry }: SourceNoticeProps) {
  const { t } = useTranslation('settings');
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
      <span>
        {text} {error ? translateMessage(error.messageRef) : null}
      </span>
      {onRetry ? (
        <Button size="sm" onClick={onRetry}>
          {t('common:actions.retry')}
        </Button>
      ) : null}
    </div>
  );
}
