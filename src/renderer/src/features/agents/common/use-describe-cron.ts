import { useTranslation } from 'react-i18next';
import { describeCron } from '../lib/cron';

/** Returns a function that turns a cron expression into a sentence in the current language. */
export function useDescribeCron(): (cron: string) => string {
  const { t, i18n } = useTranslation('agents');
  return (cron) => describeCron(cron, (key, options) => t(key, { ...options }), i18n.language);
}
