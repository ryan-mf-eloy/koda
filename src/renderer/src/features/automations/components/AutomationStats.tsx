import { useTranslation } from 'react-i18next';
import type { Automation } from '@/domain';
import { AnimatedNumber, Stat } from '@/design-system/primitives';
import { formatPercent } from '@/shared/lib/format';
import { overview } from '../lib/stats';

export interface AutomationStatsProps {
  automations: Automation[];
}

/** Active · Runs this week · Success rate, as plain numbers (no boxes). */
export function AutomationStats({ automations }: AutomationStatsProps) {
  const { t } = useTranslation('automations');
  const stats = overview(automations);
  return (
    <div className="grid grid-cols-3 gap-6">
      <div>
        <Stat
          label={t('stats.active')}
          value={<AnimatedNumber value={stats.active} />}
          hint={t('stats.activeHint', { total: automations.length })}
        />
      </div>
      <div>
        <Stat label={t('stats.runsWeek')} value={<AnimatedNumber value={stats.runsThisWeek} />} />
      </div>
      <div>
        <Stat
          label={t('stats.successRate')}
          value={
            stats.successRate === undefined ? t('stats.noData') : formatPercent(stats.successRate)
          }
          hint={t('stats.successHint')}
        />
      </div>
    </div>
  );
}
