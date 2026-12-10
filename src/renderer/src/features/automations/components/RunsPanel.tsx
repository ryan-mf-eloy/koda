import { History } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Automation } from '@/domain';
import { EmptyState } from '@/design-system/primitives';
import { listItem, useVariants } from '@/design-system/motion';
import { formatCost, formatDuration, formatPercent } from '@/shared/lib/format';
import { averageCost, averageDuration, successRate } from '../lib/stats';
import { useAutomationsStore } from '../store/automations-store';
import { RunItem } from './RunItem';

export interface RunsPanelProps {
  automation: Automation;
}

/** Summary chips, then the run history, newest first. */
export function RunsPanel({ automation }: RunsPanelProps) {
  const { t, i18n } = useTranslation('automations');
  const conversationId = useAutomationsStore(
    (state) => state.extras[automation.id]?.conversationId,
  );
  const [open, setOpen] = useState<string | null>(null);
  const item = useVariants(listItem);
  const rate = successRate(automation.runs);
  const avgDuration = averageDuration(automation.runs);
  const avgCost = averageCost(automation.runs);

  const chips = [
    { label: t('summary.successRate'), value: rate === undefined ? '—' : formatPercent(rate) },
    {
      label: t('summary.avgDuration'),
      value: avgDuration === undefined ? '—' : formatDuration(avgDuration),
    },
    {
      label: t('summary.avgCost'),
      value: avgCost === undefined ? '—' : formatCost(avgCost, i18n.language),
    },
  ];

  return (
    <section aria-labelledby="automation-runs" className="flex min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 id="automation-runs" className="text-sm font-medium">
          {t('detail.runs')}
        </h2>
        <span className="text-xs text-fg-muted tabular">{automation.runs.length}</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {chips.map((chip) => (
          <div
            key={chip.label}
            className="flex flex-col rounded-lg border border-line bg-surface px-3 py-2"
          >
            <span className="text-2xs text-fg-muted">{chip.label}</span>
            <span className="text-base font-medium tabular">{chip.value}</span>
          </div>
        ))}
      </div>
      {automation.runs.length === 0 ? (
        <EmptyState
          size="sm"
          icon={<History strokeWidth={1.75} className="size-5" />}
          title={t('detail.noRuns')}
          description={t('detail.noRunsHint')}
        />
      ) : (
        <ol className="flex flex-col">
          <AnimatePresence initial={false}>
            {automation.runs.map((run) => (
              <motion.li
                key={run.id}
                variants={item}
                initial="hidden"
                animate="visible"
                layout="position"
              >
                <RunItem
                  run={run}
                  automation={automation}
                  conversationId={conversationId}
                  expanded={open === run.id}
                  onToggle={() => setOpen((current) => (current === run.id ? null : run.id))}
                />
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      )}
    </section>
  );
}
