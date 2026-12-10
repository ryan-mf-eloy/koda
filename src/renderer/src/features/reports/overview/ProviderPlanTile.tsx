import { useTranslation } from 'react-i18next';
import type { ProviderUsageRow } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { Meter } from '@/design-system/primitives';
import { useFormatters } from '../lib/use-formatters';

export interface ProviderPlanTileProps {
  row: ProviderUsageRow;
}

/**
 * One provider: logo and name, how it is paid for (plan, API key or local), the plan's tightest
 * limit, then API spend on the left and the plan's prorated price on the right.
 */
export function ProviderPlanTile({ row }: ProviderPlanTileProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const { plan } = row;
  const billing = plan
    ? t('plans.plan', { name: plan.name, price: f.cost(plan.monthlyUsd) })
    : row.local
      ? t('plans.local')
      : t('plans.payg');

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg bg-inset p-4">
      <div className="flex items-center gap-2.5">
        <ProviderIcon brand={row.brand} size={20} label={null} className="text-fg" />
        <span className="truncate text-base font-medium text-fg">{row.label}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="truncate text-sm text-fg-secondary">{billing}</span>
        {plan ? (
          <Meter
            value={plan.used}
            aria-label={t('plans.limit', { label: plan.limitLabel ?? '' })}
            valueText={f.percent(plan.used)}
          />
        ) : (
          <span aria-hidden className="h-1" />
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2 text-xs text-fg-muted tabular">
        <span>
          {t('plans.api')} <span className="text-fg">{f.cost(row.apiCostUsd)}</span>
        </span>
        {plan ? (
          <span>
            {t('plans.planCost')} <span className="text-fg">{f.cost(plan.costUsd)}</span>
          </span>
        ) : null}
      </div>
    </li>
  );
}
