import { useTranslation } from 'react-i18next';
import { Button, EmptyState } from '@/design-system/primitives';

export interface ComingSoonProps {
  /** Error-code message key (`errors` namespace) when the query failed instead. */
  errorKey?: string;
  onRetry?: () => void;
}

/**
 * The shared empty state of a procedure the Core does not serve yet (L30 §5.3, key
 * `common.coming_soon`), or of a query that failed four times, with Retry (§5.4 rule 8).
 */
export function ComingSoon({ errorKey, onRetry }: ComingSoonProps) {
  const { t } = useTranslation();
  return (
    <EmptyState
      size="sm"
      title={errorKey ? t(errorKey, { ns: 'errors' }) : t('coming_soon')}
      action={
        errorKey && onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            {t('actions.retry')}
          </Button>
        ) : undefined
      }
    />
  );
}
