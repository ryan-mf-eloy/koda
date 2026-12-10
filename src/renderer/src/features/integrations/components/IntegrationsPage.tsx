import { useTranslation } from 'react-i18next';
import { usePageTab } from '@/shared/layout';

/** Placeholder — replaced by the real page. */
export function IntegrationsPage() {
  const { t } = useTranslation('integrations');
  usePageTab({ title: t('title') });
  return <div className="p-6 text-fg-muted">{t('title')}</div>;
}
