import { useTranslation } from 'react-i18next';
import { ProviderIcon } from '@/design-system/brands';
import { Meter } from '@/design-system/primitives';
import { formatDuration, formatPercent } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { usePreferences } from '@/shared/preferences';
import { useUsageLabel } from '@/features/providers';
import type { TightestLimit } from '../lib/summary';

export interface LimitRowProps {
  limit?: TightestLimit;
}

const WARN_AT = 0.8;
const CRITICAL_AT = 0.95;

/** `[logo] Anthropic · Opus weekly ▬▬▬ 83% used · resets in 4d 6h`, as the status bar counts it. */
export function LimitRow({ limit }: LimitRowProps) {
  const { t } = useTranslation('home');
  const usageLabel = useUsageLabel();
  const display = usePreferences((state) => state.usageDisplay);

  if (!limit) return <p className="text-sm text-fg-muted">{t('cost.noLimits')}</p>;

  const { provider, window } = limit;
  const used = Math.min(1, Math.max(0, window.used));
  const shown = formatPercent(display === 'used' ? used : 1 - used);
  const value = t(display === 'used' ? 'cost.used' : 'cost.remaining', { value: shown });
  const resets = t('cost.resets', {
    time: formatDuration(window.resetsInSeconds - (window.resetsInSeconds % 60)),
  });
  const name = `${provider.name} · ${usageLabel(window)}`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex min-w-0 items-center gap-2">
          <ProviderIcon brand={provider.brand} size={16} label={null} className="text-fg" />
          <span className="truncate text-fg">{name}</span>
        </span>
        <span className="shrink-0 text-xs text-fg-muted tabular">
          <span
            className={cn(
              used >= WARN_AT && 'font-medium text-fg',
              used >= CRITICAL_AT && 'text-danger',
            )}
          >
            {value}
          </span>{' '}
          · {resets}
        </span>
      </div>
      <Meter
        value={used}
        warnAt={WARN_AT}
        criticalAt={CRITICAL_AT}
        aria-label={`${t('cost.limit')}: ${name}`}
        valueText={`${value}, ${resets}`}
      />
    </div>
  );
}
