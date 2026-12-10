import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UsageReport } from '@/domain';
import {
  AnimatedNumber,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Meter,
} from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useReportsStore } from '../lib/reports-store';
import { useFormatters } from '../lib/use-formatters';
import { BudgetDialog } from './BudgetDialog';

export interface BudgetCardProps {
  budget: UsageReport['budget'];
}

/** Month-to-date spend against the limit, with a dashed marker where the month will land. */
export function BudgetCard({ budget }: BudgetCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const open = useReportsStore((s) => s.budgetDialogOpen);
  const setOpen = useReportsStore((s) => s.setBudgetDialogOpen);
  const override = useReportsStore((s) => s.budgetUsd);
  const limit = override ?? budget.monthlyLimitUsd;
  const { spentUsd: spent, projectedUsd: projected } = budget;
  const over = projected > limit;
  const scale = Math.max(limit, projected) * 1.06;
  const at = (value: number) => `${(value / scale) * 100}%`;

  return (
    <Card>
      <CardHeader className="items-center">
        <CardTitle>{t('budget.title')}</CardTitle>
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
          {t('budget.set')}
        </Button>
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        <div className="flex items-baseline gap-1.5">
          <AnimatedNumber
            value={spent}
            format={f.cost}
            className="text-2xl font-semibold tracking-tight text-fg"
          />
          <span className="text-sm text-fg-muted tabular">
            {t('budget.of', { limit: f.wholeCost(limit) })}
          </span>
        </div>

        <div className="relative pt-5 pb-5">
          <span
            className={cn(
              'absolute top-0 -translate-x-full pr-1 text-2xs tabular',
              over ? 'text-warning' : 'text-fg-muted',
            )}
            style={{ left: at(projected) }}
          >
            {t('budget.projectedShort')}
          </span>
          <Meter
            value={spent / scale}
            warnAt={over ? 0 : 0.8}
            size="md"
            aria-label={t('budget.title')}
            valueText={t('budget.valueText', { spent: f.cost(spent), limit: f.cost(limit) })}
          />
          <span
            aria-hidden
            className="absolute top-4 h-3.5 w-px bg-fg-secondary"
            style={{ left: at(limit) }}
          />
          <span
            aria-hidden
            className={cn(
              'absolute top-4 h-3.5 border-l border-dashed',
              over ? 'border-warning' : 'border-fg-muted',
            )}
            style={{ left: at(projected) }}
          />
          <span
            className="absolute bottom-0 -translate-x-full pr-1 text-2xs text-fg-muted tabular"
            style={{ left: at(limit) }}
          >
            {t('budget.limit')}
          </span>
        </div>

        <dl className="grid grid-cols-2 gap-3 text-xs">
          <div className="flex flex-col gap-0.5">
            <dt className="text-fg-muted">{t('budget.projected')}</dt>
            <dd
              className={over ? 'font-medium text-warning tabular' : 'font-medium text-fg tabular'}
            >
              {f.cost(projected)}
            </dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-fg-muted">{t('budget.left')}</dt>
            <dd className="font-medium text-fg tabular">{f.cost(Math.max(0, limit - spent))}</dd>
          </div>
        </dl>

        {over ? (
          <p className="flex items-start gap-2 rounded-md bg-warning-soft px-2.5 py-2 text-xs text-warning">
            <TriangleAlert strokeWidth={1.75} className="mt-px size-3.5 shrink-0" />
            {t('budget.overWarning', { amount: f.cost(projected - limit) })}
          </p>
        ) : null}
      </CardBody>
      <BudgetDialog open={open} onOpenChange={setOpen} current={limit} projected={projected} />
    </Card>
  );
}
