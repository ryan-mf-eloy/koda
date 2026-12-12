import { CloudCheck, CloudOff, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import { ON_MOCK_CORE, type StatusSnapshotEntity } from '@/services';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';
import { useReducedMotion } from '@/shared/preferences';
import { PopoverSection } from './PopoverSection';
import { StatusItem } from './StatusItem';
import { clockNow } from '@/shared/live';

export interface SyncItemProps {
  /** The Core's state; `none` never reaches here (the bar leaves the item out, L22 §9). */
  initial: Exclude<StatusSnapshotEntity['sync'], 'none'>;
  /** When the last sync succeeded, if the Core knows. */
  lastSuccessAt: string | null;
  measure?: boolean;
}

/**
 * Sync glyph: synced, syncing (spins) or offline. "Sync now" needs `status.syncNow` (M8): the web
 * demo runs a short pretend sync, a real Core shows it as coming soon.
 */
export function SyncItem({ initial, lastSuccessAt, measure }: SyncItemProps) {
  const { t, i18n } = useTranslation('statusbar');
  const reduced = useReducedMotion();
  const [state, setState] = useState(initial);
  const [lastSync, setLastSync] = useState(lastSuccessAt ? Date.parse(lastSuccessAt) : null);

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
              disabled={!ON_MOCK_CORE}
              title={ON_MOCK_CORE ? undefined : t('common:coming_soon')}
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
          {lastSync !== null ? (
            <p className="mt-1 text-xs text-fg-muted">
              {t('sync.last', {
                time: formatRelative(
                  new Date(lastSync).toISOString(),
                  new Date(clockNow()),
                  i18n.language,
                ),
              })}
            </p>
          ) : null}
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
