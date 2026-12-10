import { BellRing } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { Sparkline } from '@/design-system/charts';
import { seededRandom } from '@/design-system/mascots';
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  Meter,
  Select,
  Switch,
} from '@/design-system/primitives';
import { formatDuration } from '@/shared/lib/format';
import { usePreferences } from '@/shared/preferences';
import { defaultAlert, useReportsStore } from '../lib/reports-store';
import { useFormatters } from '../lib/use-formatters';

export interface ProviderLimitCardProps {
  provider: Provider;
}

/** Use of the last seven windows, ending with the current one. */
function history(id: string, current: number): number[] {
  const random = seededRandom(id);
  return [...Array.from({ length: 6 }, () => 0.25 + random() * 0.6), current];
}

const THRESHOLDS = ['0.5', '0.7', '0.8', '0.9'];

export function ProviderLimitCard({ provider }: ProviderLimitCardProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const display = usePreferences((s) => s.usageDisplay);
  const rule = useReportsStore((s) => s.alerts[provider.id]) ?? defaultAlert;
  const setAlert = useReportsStore((s) => s.setAlert);

  return (
    <Card>
      <CardHeader className="items-center">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 items-center justify-center rounded-md bg-hover text-fg">
            <ProviderIcon brand={provider.brand} size={16} label={null} />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-fg">{provider.name}</div>
            <div className="truncate text-xs text-fg-muted">
              {provider.plan ?? t(`limits.auth.${provider.auth}`)}
            </div>
          </div>
        </div>
        <Badge tone="success" dot size="sm">
          {t('common:status.connected')}
        </Badge>
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        {provider.usage.map((window) => {
          const shown = display === 'used' ? window.used : 1 - window.used;
          return (
            <div
              key={window.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5"
            >
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-fg">{window.label}</span>
                <span className="text-xs text-fg-muted tabular">
                  {t(`limits.${display}`, { value: f.percent(shown) })}
                </span>
              </div>
              <Sparkline
                values={history(`${provider.id}-${window.id}`, window.used)}
                width={64}
                height={20}
                className="row-span-2"
                label={t('limits.history')}
              />
              <Meter
                value={window.used}
                size="md"
                aria-label={window.label}
                valueText={t('limits.used', { value: f.percent(window.used) })}
              />
              <span className="col-start-1 text-xs text-fg-muted tabular">
                {t('limits.resets', { time: formatDuration(window.resetsInSeconds) })}
              </span>
            </div>
          );
        })}
        <div className="-mx-4 -mb-4 flex items-center gap-3 border-t border-line px-4 py-2.5">
          <BellRing strokeWidth={1.75} className="size-4 text-fg-muted" />
          <Switch
            size="sm"
            checked={rule.enabled}
            onCheckedChange={(enabled) => setAlert(provider.id, { enabled })}
            label={t('limits.alert')}
          />
          <Select
            size="sm"
            className="ml-auto w-24"
            value={String(rule.threshold)}
            disabled={!rule.enabled}
            onValueChange={(value) => setAlert(provider.id, { threshold: Number(value) })}
            options={THRESHOLDS.map((value) => ({ value, label: f.percent(Number(value)) }))}
            aria-label={t('limits.threshold')}
          />
        </div>
      </CardBody>
    </Card>
  );
}
