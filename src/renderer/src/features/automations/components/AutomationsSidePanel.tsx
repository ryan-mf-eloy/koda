import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Automation } from '@/domain';
import { KeyValue, ListRow, SectionHeader } from '@/design-system/primitives';
import { formatCost, formatRelative, formatTokens } from '@/shared/lib/format';
import { runCost, runTotal } from '../lib/stats';
import { RunStatusGlyph } from './RunStatusGlyph';

export interface AutomationsSidePanelProps {
  automations: Automation[];
  /**
   * The detail page of one automation: `automations` holds only that one, failure rows show
   * the run's own summary and don't navigate.
   */
  single?: boolean;
}

const WEEK = 7 * 24 * 3600 * 1000;

/** Right panel: this week's spend and the latest failures to look at. */
export function AutomationsSidePanel({ automations, single = false }: AutomationsSidePanelProps) {
  const { t, i18n } = useTranslation('automations');
  const navigate = useNavigate();
  const since = new Date().getTime() - WEEK;
  const week = automations.flatMap((automation) =>
    automation.runs
      .filter((run) => new Date(run.startedAt).getTime() >= since)
      .map((run) => ({ automation, run })),
  );
  const runs = week.map(({ run }) => run);
  const tokens = runTotal(runs, (run) => run.tokens);
  const cost = runTotal(runs, runCost);
  const failures = week
    .filter(({ run }) => run.status === 'failed')
    .sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt))
    .slice(0, 5);

  return (
    <div className="flex flex-col gap-4 p-3">
      <section>
        <SectionHeader title={t('panel.thisWeek')} />
        <KeyValue
          className="px-2"
          items={[
            { label: t('stats.runsWeek'), value: week.length },
            {
              label: t('panel.tokens'),
              value: tokens === null ? '—' : formatTokens(tokens, i18n.language),
            },
            {
              label: t('panel.cost'),
              value: cost === null ? '—' : formatCost(cost, i18n.language),
            },
          ]}
        />
      </section>
      <section>
        <SectionHeader title={t('panel.failures')} count={failures.length} />
        {failures.length === 0 ? (
          <p className="px-2 text-xs text-fg-muted">{t('panel.noFailures')}</p>
        ) : (
          failures.map(({ automation, run }) => (
            <ListRow
              key={run.id}
              size="lg"
              leading={<RunStatusGlyph status="failed" />}
              title={single ? run.summary : automation.name}
              subtitle={single ? undefined : run.summary}
              meta={formatRelative(run.startedAt, new Date(), i18n.language)}
              onClick={single ? undefined : () => navigate(`/automations/${automation.id}`)}
            />
          ))
        )}
      </section>
    </div>
  );
}
