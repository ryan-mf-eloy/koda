import { useTranslation } from 'react-i18next';
import type { ProviderUsageRow } from '@/domain';
import { Card, CardDescription, CardHeader, CardTitle } from '@/design-system/primitives';
import { useFormatters } from '../lib/use-formatters';
import { ProviderPlanTile } from './ProviderPlanTile';

export interface ProviderPlansCardProps {
  rows: ProviderUsageRow[];
}

/** Subscription plans and API spend side by side, one tile per provider. */
export function ProviderPlansCard({ rows }: ProviderPlansCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const api = rows.reduce((sum, row) => sum + row.apiCostUsd, 0);
  const plans = rows.reduce((sum, row) => sum + (row.plan?.costUsd ?? 0), 0);

  return (
    <Card>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>{t('plans.title')}</CardTitle>
          <CardDescription className="tabular">
            {t('plans.summary', { api: f.cost(api), plans: f.cost(plans) })}
          </CardDescription>
        </div>
      </CardHeader>
      <ul className="grid gap-2 px-4 pb-4 @2xl:grid-cols-2 @5xl:grid-cols-4">
        {rows.map((row) => (
          <ProviderPlanTile key={row.id} row={row} />
        ))}
      </ul>
    </Card>
  );
}
