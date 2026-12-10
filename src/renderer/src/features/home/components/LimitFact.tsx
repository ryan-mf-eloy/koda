import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ProviderIcon } from '@/design-system/brands';
import { formatDuration, formatPercent } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { usePreferences } from '@/shared/preferences';
import { useUsageLabel } from '@/features/providers';
import type { TightestLimit } from '../lib/summary';
import { quietLink } from '../lib/styles';

export interface LimitFactProps {
  limit: TightestLimit;
}

const WARN_AT = 0.8;
const CRITICAL_AT = 0.95;

/** `[logo] Anthropic 83% used · resets in 4d 6h` — the tightest plan limit, as the status bar counts it. */
export function LimitFact({ limit }: LimitFactProps) {
  const { t } = useTranslation('home');
  const usageLabel = useUsageLabel();
  const display = usePreferences((state) => state.usageDisplay);
  const { provider, window } = limit;
  const used = Math.min(1, Math.max(0, window.used));
  const shown = formatPercent(display === 'used' ? used : 1 - used);
  const value = t(display === 'used' ? 'cost.used' : 'cost.remaining', { value: shown });
  const resets = t('cost.resets', {
    time: formatDuration(window.resetsInSeconds - (window.resetsInSeconds % 60)),
  });

  return (
    <Link
      to="/providers"
      title={`${provider.name} · ${usageLabel(window)}`}
      className={cn(quietLink, 'inline-flex items-baseline gap-1.5 whitespace-nowrap')}
    >
      <ProviderIcon
        brand={provider.brand}
        size={14}
        label={null}
        className="self-center text-fg-secondary"
      />
      <span>
        {provider.name}{' '}
        <span
          className={cn(
            used >= WARN_AT && 'font-medium text-fg',
            used >= CRITICAL_AT && 'text-danger',
          )}
        >
          {value}
        </span>
      </span>
      <span className="text-fg-muted">· {resets}</span>
    </Link>
  );
}
