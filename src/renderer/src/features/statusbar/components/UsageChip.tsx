import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import type { Provider, UsageWindow } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { AnimatedNumber, Meter } from '@/design-system/primitives';
import { formatDuration, formatPercent } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { usePreferences } from '@/shared/preferences';
import type { UsageLevel } from '../lib/overflow';
import { byTightest, CRITICAL_AT, displayRatio, usageTone, WARN_AT } from '../lib/usage';
import { StatusItem } from './StatusItem';
import { UsagePopover } from './UsagePopover';
import { useUsageLabel } from '@/features/providers';

export interface UsageChipProps {
  provider: Provider;
  level: UsageLevel;
  measure?: boolean;
}

const percent = (value: number) => `${Math.round(value)}%`;
/** Only the number takes the tone; the chip itself stays neutral. */
const toneText = {
  neutral: undefined,
  warning: 'font-medium text-fg',
  danger: 'font-medium text-danger',
} as const;
const resetIn = (window: UsageWindow) =>
  formatDuration(window.resetsInSeconds - (window.resetsInSeconds % 60));

/**
 * `[logo] [mini bar] 83% 4d 6h` for one provider: only its tightest window, so several providers fit
 * without a wall of numbers. Every window is listed in the popover. `compact` drops the reset time.
 */
export function UsageChip({ provider, level, measure }: UsageChipProps) {
  const { t } = useTranslation('statusbar');
  const usageLabel = useUsageLabel();
  const mode = usePreferences((state) => state.usageDisplay);
  const compact = usePreferences((state) => state.statusBarDetail === 'compact');
  const sorted = byTightest(provider.usage);
  const tightest = sorted[0];
  const windows = sorted.slice(0, 1);
  const showReset = level !== 'no-label' && !compact;
  const tone = usageTone(tightest?.used ?? 0);

  return (
    <StatusItem
      measure={measure}
      tone={tone}
      label={`${t('usage.chip', { provider: provider.name })}: ${windows
        .map((w) =>
          [formatPercent(displayRatio(w.used, mode)), showReset && resetIn(w)]
            .filter(Boolean)
            .join(' '),
        )
        .join(' · ')}`}
      description={provider.usage
        .map((w) => `${usageLabel(w)} ${formatPercent(displayRatio(w.used, mode))}`)
        .join(', ')}
      popover={<UsagePopover provider={provider} />}
    >
      <ProviderIcon brand={provider.brand} size={14} label={null} />
      {level === 'full' && tightest ? (
        <Meter
          value={tightest.used}
          warnAt={WARN_AT}
          criticalAt={CRITICAL_AT}
          className="w-6 bg-line-strong"
        />
      ) : null}
      <span className="flex items-center gap-1.5 tabular">
        {windows.map((window, index) => (
          <Fragment key={window.id}>
            {index > 0 ? <span className="opacity-50">·</span> : null}
            <span className="flex items-center gap-1">
              {measure ? (
                <span className={cn('tabular', toneText[tone])}>
                  {formatPercent(displayRatio(window.used, mode))}
                </span>
              ) : (
                <AnimatedNumber
                  value={displayRatio(window.used, mode) * 100}
                  format={percent}
                  className={toneText[tone]}
                />
              )}
              {showReset ? <span>{resetIn(window)}</span> : null}
            </span>
          </Fragment>
        ))}
      </span>
    </StatusItem>
  );
}
