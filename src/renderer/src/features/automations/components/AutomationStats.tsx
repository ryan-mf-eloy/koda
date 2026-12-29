import { useTranslation } from 'react-i18next';
import { AnimatedNumber, Stat } from '@/design-system/primitives';
import { useQuery } from '@/services';
import { formatPercent } from '@/shared/lib/format';

export interface AutomationStatsProps {
  /** Undefined while the pages of the list still arrive. */
  total: number | undefined;
}

/** Active · Runs this week · Success rate, as the Core counts them. */
export function AutomationStats({ total }: AutomationStatsProps) {
  const { t } = useTranslation('automations');
  const { data } = useQuery('automations.overview', {});
  const none = t('stats.noData');
  return (
    <div className="grid grid-cols-3 gap-6">
      <Stat
        label={t('stats.active')}
        value={data ? <AnimatedNumber value={data.active} /> : none}
        hint={total === undefined ? undefined : t('stats.activeHint', { total })}
      />
      <Stat
        label={t('stats.runsWeek')}
        value={data ? <AnimatedNumber value={data.runsThisWeek} /> : none}
      />
      <Stat
        label={t('stats.successRate')}
        value={data?.successRate === undefined ? none : formatPercent(data.successRate)}
        hint={t('stats.successHint')}
      />
    </div>
  );
}
