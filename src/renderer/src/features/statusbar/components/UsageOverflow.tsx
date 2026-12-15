import { useTranslation } from 'react-i18next';
import { knownWindows } from '@/shared/models';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { Meter } from '@/design-system/primitives';
import { formatDuration, formatPercent } from '@/shared/lib/format';
import { usePreferences } from '@/shared/preferences';
import {
  CRITICAL_AT,
  displayRatio,
  tightestWindow,
  usageTone,
  WARN_AT,
  worstTone,
} from '../lib/usage';
import { PopoverSection } from './PopoverSection';
import { Hidden, StatusItem } from './StatusItem';
import { useUsageLabel } from '@/features/providers';

export interface UsageOverflowProps {
  providers: Provider[];
  measure?: boolean;
}

/** "+N" chip collecting providers that no longer fit, with a compact list in its popover. */
export function UsageOverflow({ providers, measure }: UsageOverflowProps) {
  const { t } = useTranslation('statusbar');
  const usageLabel = useUsageLabel();
  const mode = usePreferences((state) => state.usageDisplay);
  const tone = worstTone(
    providers.map((p) => usageTone(tightestWindow(knownWindows(p.usage))?.used ?? 0)),
  );

  return (
    <StatusItem
      measure={measure}
      tone={tone}
      popover={
        <PopoverSection
          title={t('usage.more', { count: providers.length })}
          className="flex flex-col gap-3"
        >
          {providers.map((provider) => {
            const window = tightestWindow(knownWindows(provider.usage));
            if (!window) return null;
            return (
              <div key={provider.id} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-xs">
                  <ProviderIcon brand={provider.brand} size={14} label={null} />
                  <span className="font-medium text-fg">{provider.name}</span>
                  <span className="text-fg-muted">{usageLabel(window)}</span>
                  <span className="ml-auto text-fg-secondary tabular">
                    {formatPercent(displayRatio(window.used, mode))} ·{' '}
                    {formatDuration(window.resetsInSeconds - (window.resetsInSeconds % 60))}
                  </span>
                </div>
                <Meter value={window.used} warnAt={WARN_AT} criticalAt={CRITICAL_AT} />
              </div>
            );
          })}
        </PopoverSection>
      }
    >
      <span className="flex -space-x-1">
        {providers.slice(0, 2).map((provider) => (
          <ProviderIcon key={provider.id} brand={provider.brand} size={14} label={null} />
        ))}
      </span>
      <span className="tabular">+{providers.length}</span>
      {measure ? null : (
        <Hidden space="before">{t('usage.moreSuffix', { count: providers.length })}</Hidden>
      )}
    </StatusItem>
  );
}
