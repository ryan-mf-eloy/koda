import { useTranslation } from 'react-i18next';
import { Stat } from '@/design-system/primitives';
import { Sparkline } from '@/design-system/charts';
import { formatCost, formatTokens } from '@/shared/lib/format';
import type { EditorSection } from '../lib/sections';
import { useDraft } from '../store/draft-context';
import { ActivityTimeline } from './ActivityTimeline';
import { CurrentActivity } from './CurrentActivity';
import { SectionFrame } from './SectionFrame';

export interface OverviewSectionProps {
  onSelectSection: (section: EditorSection) => void;
}

export function OverviewSection({ onSelectSection }: OverviewSectionProps) {
  const { t, i18n } = useTranslation('agents');
  const agent = useDraft((state) => state.original);
  const stats = agent.stats ?? {
    messages: 0,
    tasksDone: 0,
    tokensThisWeek: 0,
    costThisWeekUsd: 0,
    tokensByDay: [0, 0, 0, 0, 0, 0, 0],
  };
  const card = 'rounded-lg border border-line bg-surface p-4';

  return (
    <SectionFrame section="overview">
      <div className="grid grid-cols-2 gap-3 2xl:grid-cols-4">
        <Stat className={card} label={t('overview.messages')} value={stats.messages} />
        <Stat className={card} label={t('overview.tasksDone')} value={stats.tasksDone} />
        <div className={`${card} flex items-end justify-between gap-2`}>
          <Stat
            label={t('overview.tokens')}
            value={formatTokens(stats.tokensThisWeek, i18n.language)}
          />
          <Sparkline
            values={stats.tokensByDay}
            width={56}
            height={22}
            area
            label={t('overview.tokensTrend')}
          />
        </div>
        <Stat
          className={card}
          label={t('overview.cost')}
          value={formatCost(stats.costThisWeekUsd, i18n.language)}
        />
      </div>
      <CurrentActivity agent={agent} onSelectSection={onSelectSection} />
      <ActivityTimeline activity={agent.recentActivity} />
    </SectionFrame>
  );
}
