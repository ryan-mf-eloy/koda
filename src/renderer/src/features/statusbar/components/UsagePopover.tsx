import { RefreshCw, Settings2, TriangleAlert } from 'lucide-react';
import { knownWindows } from '@/shared/models';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import {
  Badge,
  Button,
  IconButton,
  Meter,
  PopoverClose,
  Tooltip,
  toast,
} from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { formatDuration, formatPercent } from '@/shared/lib/format';
import { usePreferences } from '@/shared/preferences';
import { byTightest, CRITICAL_AT, displayRatio, usageTone, WARN_AT } from '../lib/usage';
import { PopoverSection } from './PopoverSection';
import { useUsageLabel } from '@/features/providers';

export interface UsagePopoverProps {
  provider: Provider;
}

/** Provider name and plan, then each usage window as a full-width meter, tightest first. */
export function UsagePopover({ provider }: UsagePopoverProps) {
  const { t } = useTranslation('statusbar');
  const usageLabel = useUsageLabel();
  const navigate = useNavigate();
  const mode = usePreferences((state) => state.usageDisplay);
  const setPreferences = usePreferences((state) => state.set);
  const windows = byTightest(knownWindows(provider.usage));
  const tone = usageTone(windows[0]?.used ?? 0);

  return (
    <PopoverSection
      title={
        <span className="flex items-center gap-2">
          <ProviderIcon brand={provider.brand} size={16} label={null} />
          {provider.name}
        </span>
      }
      meta={
        <Badge size="sm">
          {provider.plan ? t('usage.plan', { plan: provider.plan.name }) : t('usage.apiKey')}
        </Badge>
      }
      footer={
        <>
          <Button
            size="sm"
            variant="ghost"
            className="mr-auto"
            onClick={() => setPreferences({ usageDisplay: mode === 'used' ? 'remaining' : 'used' })}
          >
            {mode === 'used' ? t('usage.showRemaining') : t('usage.showUsed')}
          </Button>
          <Tooltip content={t('usage.refresh')}>
            <IconButton
              size="sm"
              label={t('usage.refresh')}
              onClick={() =>
                toast({ title: t('usage.refreshed'), tone: 'success', duration: 2000 })
              }
            >
              <RefreshCw strokeWidth={1.75} />
            </IconButton>
          </Tooltip>
          <PopoverClose asChild>
            <Button
              size="sm"
              variant="ghost"
              icon={<Settings2 strokeWidth={1.75} />}
              onClick={() => navigate('/providers')}
            >
              {t('usage.manage')}
            </Button>
          </PopoverClose>
        </>
      }
      className="flex flex-col gap-3"
    >
      {tone !== 'neutral' ? (
        <p
          className={cn(
            'flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs',
            tone === 'danger'
              ? 'bg-danger-soft text-danger'
              : // Amber text is under 4.5:1 on light; keep the colour in the icon only.
                'bg-warning-soft text-warning light:text-fg light:[&_svg]:text-warning',
          )}
        >
          <TriangleAlert strokeWidth={1.75} className="size-3.5 shrink-0" />
          {tone === 'danger' ? t('usage.critical') : t('usage.warning')}
        </p>
      ) : null}
      {windows.map((window) => {
        const ratio = displayRatio(window.used, mode);
        const windowTone = usageTone(window.used);
        return (
          <div key={window.id} className="flex flex-col gap-1.5">
            <div className="flex items-baseline gap-2 text-xs">
              <span className="font-medium text-fg">{usageLabel(window)}</span>
              <span
                className={cn(
                  'tabular',
                  windowTone === 'danger' && 'text-danger',
                  windowTone === 'warning' && 'font-medium text-warning light:text-fg',
                  windowTone === 'neutral' && 'text-fg-secondary',
                )}
              >
                {t(mode === 'used' ? 'usage.used' : 'usage.left', {
                  percent: formatPercent(ratio),
                })}
              </span>
              <span className="ml-auto text-fg-muted tabular">
                {t('usage.resetsIn', {
                  time: formatDuration(window.resetsInSeconds - (window.resetsInSeconds % 60)),
                })}
              </span>
            </div>
            <Meter
              value={window.used}
              warnAt={WARN_AT}
              criticalAt={CRITICAL_AT}
              size="md"
              aria-label={usageLabel(window)}
              valueText={formatPercent(window.used)}
            />
          </div>
        );
      })}
    </PopoverSection>
  );
}
