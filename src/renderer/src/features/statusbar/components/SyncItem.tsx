import { CloudCheck, CloudOff, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { StatusSnapshot } from '@/domain';
import { Button } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';
import { useReducedMotion } from '@/shared/preferences';
import { PopoverSection } from './PopoverSection';
import { StatusItem } from './StatusItem';
import { appStartedAt, clockNow } from '@/shared/live';

export interface SyncItemProps {
  initial: StatusSnapshot['sync'];
  measure?: boolean;
}

const loadedAt = appStartedAt() - 2 * 60_000;

/** Sync glyph: synced, syncing (spins) or offline. "Sync now" runs a short fake sync. */
export function SyncItem({ initial, measure }: SyncItemProps) {
  const { t, i18n } = useTranslation('statusbar');
  const reduced = useReducedMotion();
  const [state, setState] = useState(initial);
  const [lastSync, setLastSync] = useState(loadedAt);

  useEffect(() => {
    if (state !== 'syncing') return;
    const id = window.setTimeout(() => {
      setState('synced');
      setLastSync(clockNow());
    }, 1600);
    return () => window.clearTimeout(id);
  }, [state]);

  const Icon = state === 'offline' ? CloudOff : state === 'syncing' ? RefreshCw : CloudCheck;
  const label = t(`sync.state.${state}`);

  return (
    <StatusItem
      measure={measure}
      align="end"
      iconLabel={t('sync.label', { state: label })}
      popover={
        <PopoverSection
          title={t('sync.title')}
          footer={
            <Button
              size="sm"
              variant="ghost"
              loading={state === 'syncing'}
              icon={<RefreshCw strokeWidth={1.75} />}
              onClick={() => setState('syncing')}
            >
              {t('sync.now')}
            </Button>
          }
        >
          <p className="flex items-center gap-2 text-xs text-fg-secondary">
            <Icon strokeWidth={1.75} className="size-3.5 text-fg-muted" />
            {label}
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            {t('sync.last', {
              time: formatRelative(
                new Date(lastSync).toISOString(),
                new Date(clockNow()),
                i18n.language,
              ),
            })}
          </p>
        </PopoverSection>
      }
    >
      <Icon
        strokeWidth={1.75}
        className={cn(
          state === 'syncing' && !reduced && 'animate-spin',
          state === 'offline' && 'text-danger',
        )}
      />
    </StatusItem>
  );
}
