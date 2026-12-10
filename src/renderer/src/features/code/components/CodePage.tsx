import { useTranslation } from 'react-i18next';
import { usePageTab } from '@/shared/layout';

/** Placeholder — replaced by the real page. */
export function CodePage() {
  const { t } = useTranslation('code');
  usePageTab({ title: t('title') });
  return <div className="p-6 text-fg-muted">{t('title')}</div>;
}
