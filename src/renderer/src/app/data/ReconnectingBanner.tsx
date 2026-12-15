import { useTranslation } from 'react-i18next';
import { Spinner } from '@/design-system/primitives';
import { useReconnectingBanner } from '@/services';

/**
 * "Reconnecting to Koda…" (L30 §5.5, §9): shown once the connection has been `reconnecting` for
 * 1 s, gone on `ready`. Floats over the window so the layout does not jump.
 */
export function ReconnectingBanner() {
  const { t } = useTranslation();
  const visible = useReconnectingBanner();
  if (!visible) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-11 z-50 flex justify-center">
      <p
        role="status"
        className="flex items-center gap-2 rounded-md border border-warning-line bg-surface px-3 py-1.5 text-xs text-fg shadow-md"
      >
        <Spinner size={12} className="text-warning" />
        {t('core_reconnecting')}
      </p>
    </div>
  );
}
