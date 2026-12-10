import { motion } from 'motion/react';
import type { Agent, Model, UsageReport } from '@/domain';
import { stagger, listItem, useVariants } from '@/design-system/motion';
import { ActivityHeatmapCard } from './ActivityHeatmapCard';
import { BudgetCard } from './BudgetCard';
import { CostByAgentCard } from './CostByAgentCard';
import { CostByModelCard } from './CostByModelCard';
import { ProviderPlansCard } from './ProviderPlansCard';
import { SpendCard } from './SpendCard';
import { StatRow } from './StatRow';
import { UsageChartCard } from './UsageChartCard';

const sections = stagger({ step: 0.04 });

export interface OverviewTabProps {
  report: UsageReport;
  agents: Agent[];
  models: Model[];
}

/**
 * Plans vs API per provider, spend by provider per day, headline stats, the usage chart, cost
 * breakdowns, activity heatmap and budget.
 */
export function OverviewTab({ report, agents }: OverviewTabProps) {
  // Changes whenever the visible data changes, so charts replay their entrance.
  const animationKey = `${report.range}-${Math.round(report.totals.tokens)}`;
  const container = useVariants(sections);
  const item = useVariants(listItem);

  return (
    <motion.div
      className="@container flex flex-col gap-4"
      variants={container}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={item}>
        <ProviderPlansCard rows={report.byProvider} />
      </motion.div>
      <motion.div variants={item}>
        <SpendCard report={report} animationKey={animationKey} />
      </motion.div>
      <motion.div variants={item}>
        <StatRow report={report} animationKey={animationKey} />
      </motion.div>
      <motion.div variants={item}>
        <UsageChartCard report={report} animationKey={animationKey} />
      </motion.div>
      <motion.div variants={item} className="grid gap-4 @4xl:grid-cols-2">
        <CostByModelCard
          rows={report.byModel}
          total={report.totals.costUsd}
          animationKey={animationKey}
        />
        <CostByAgentCard rows={report.byAgent} agents={agents} animationKey={animationKey} />
      </motion.div>
      <motion.div
        variants={item}
        className="grid gap-4 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      >
        <ActivityHeatmapCard rows={report.activityHeatmap} />
        <BudgetCard budget={report.budget} />
      </motion.div>
    </motion.div>
  );
}
