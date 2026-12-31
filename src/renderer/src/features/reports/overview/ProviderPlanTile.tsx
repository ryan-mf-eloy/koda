import { useTranslation } from 'react-i18next';
import { ProviderIcon } from '@/design-system/brands';
import { Meter } from '@/design-system/primitives';
import type { ProviderUsageRow } from '@/services';
import { useFormatters } from '../lib/use-formatters';

export interface ProviderPlanTileProps {
  row: ProviderUsageRow;
  name: string;
}

/**
 * One provider: how it is paid for, the tightest limit of its plan, what was billed and the API
 * price of its subscription work. A plan price is the one the user entered (L21 §9).
 */
export function ProviderPlanTile({ row, name }: ProviderPlanTileProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const { plan } = row;

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg bg-inset p-4">
      <div className="flex items-center gap-2.5">
        {row.brand ? (
          <ProviderIcon brand={row.brand} size={20} label={null} className="text-fg" />
        ) : null}
        <span className="truncate text-base font-medium text-fg">{name}</span>
      </div>
      <div className="flex flex-col gap-1.5 text-sm text-fg-secondary">
        <span className="truncate">
          {plan ? plan.name : row.local ? t('plans.local') : t('plans.payg')}
        </span>
        {plan ? (
          <>
            <span className="text-xs text-fg-muted tabular">
              {plan.monthlyUsd === null
                ? t('plans.notSet')
                : t('plans.price', { price: f.cost(plan.monthlyUsd) })}
            </span>
            {plan.used === null ? (
              <span className="text-xs text-fg-muted">{t('plans.limitUnknown')}</span>
            ) : (
              <Meter
                value={plan.used}
                aria-label={t('plans.limit', { label: plan.limitLabel ?? '' })}
                valueText={f.percent(plan.used)}
              />
            )}
          </>
        ) : null}
      </div>
      <dl className="mt-auto flex flex-col gap-0.5 text-xs text-fg-muted tabular">
        <div className="flex justify-between gap-2">
          <dt>{t('stats.billed')}</dt>
          <dd className="text-fg">{f.money(row.billedUsd, row)}</dd>
        </div>
        {row.equivalentUsd !== 0 ? (
          <div className="flex justify-between gap-2">
            <dt>{t('plans.equivalent')}</dt>
            <dd className="text-fg">{f.about(f.money(row.equivalentUsd, row))}</dd>
          </div>
        ) : null}
      </dl>
    </li>
  );
}
