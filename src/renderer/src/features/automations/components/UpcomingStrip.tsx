import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { listItem, stagger, useVariants } from '@/design-system/motion';
import { formatClock, weekdayName } from '../lib/schedule';
import { formatNextRun } from '../lib/stats';
import type { UpcomingRun } from '../lib/upcoming';

export interface UpcomingStripProps {
  runs: UpcomingRun[];
  agents: Map<string, Agent>;
}

/** The next five runs on a timeline, soonest on the left. */
export function UpcomingStrip({ runs, agents }: UpcomingStripProps) {
  const { t, i18n } = useTranslation('automations');
  const parent = useVariants(stagger());
  const item = useVariants(listItem);

  return (
    <section aria-labelledby="automations-upcoming" className="flex flex-col gap-2">
      <h2 id="automations-upcoming" className="text-xs font-medium text-fg-muted">
        {t('upcoming.title')}
      </h2>
      {runs.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-3 text-sm text-fg-muted">
          {t('upcoming.none')}
        </p>
      ) : (
        <motion.ol
          variants={parent}
          initial="hidden"
          animate="visible"
          className="relative grid grid-cols-5 gap-2 before:absolute before:top-[15px] before:right-6 before:left-6 before:h-px before:bg-line"
        >
          {runs.map(({ automation, at }) => {
            const agent = agents.get(automation.agentId);
            return (
              <motion.li
                key={`${automation.id}-${at.getTime()}`}
                variants={item}
                className="min-w-0"
              >
                <Link
                  to={`/automations/${automation.id}`}
                  className="group flex min-w-0 flex-col items-center gap-1.5 rounded-lg px-2 pb-2 text-center outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="relative z-10 flex size-8 items-center justify-center rounded-full border border-line bg-canvas">
                    {agent ? <AgentAvatar agent={agent} size="sm" showStatus={false} /> : null}
                  </span>
                  <span className="text-sm font-medium text-fg tabular">
                    {formatNextRun(at.toISOString(), t)}
                  </span>
                  <span className="w-full truncate text-xs text-fg-secondary">
                    {automation.name}
                  </span>
                  <span className="text-2xs text-fg-muted tabular">
                    {weekdayName(at.getDay(), i18n.language, 'short')}{' '}
                    {formatClock(at.getHours(), at.getMinutes(), i18n.language)}
                  </span>
                </Link>
              </motion.li>
            );
          })}
        </motion.ol>
      )}
    </section>
  );
}
