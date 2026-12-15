import { MemoryStick } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { StatusSnapshotEntity } from '@/services';
import { formatBytes, formatPercent } from '@/shared/lib/format';
import { PopoverSection } from './PopoverSection';
import { Hidden, StatusItem } from './StatusItem';

export interface MemoryItemProps {
  /** `null` when the Core does not measure it (L22 §5.1): "—". */
  bytes: number | null;
  /** Bytes per process group, when measured. */
  processes: StatusSnapshotEntity['processes'];
  measure?: boolean;
}

/** `1.2 GB` of memory in use, broken down per process in the popover when the Core measures it. */
export function MemoryItem({ bytes, processes, measure }: MemoryItemProps) {
  const { t } = useTranslation('statusbar');
  const value = bytes === null ? '—' : formatBytes(bytes);
  const total = bytes ?? 0;
  const rows = (processes ?? []).filter((row) => row.bytes > 0);

  return (
    <StatusItem
      measure={measure}
      align="end"
      popover={
        <PopoverSection
          title={t('memory.title')}
          meta={<span className="text-sm font-medium text-fg tabular">{value}</span>}
          className="flex flex-col gap-2"
        >
          {rows.length === 0 ? (
            <p className="text-xs text-fg-muted">{t('memory.unknown')}</p>
          ) : (
            <>
              <div className="flex h-1.5 overflow-hidden rounded-full bg-active">
                {rows.map((row, index) => (
                  <span
                    key={row.category}
                    className="h-full border-r border-overlay bg-fg-muted last:border-r-0"
                    style={{
                      width: formatPercent(total > 0 ? row.bytes / total : 0),
                      opacity: 1 - index * 0.17,
                    }}
                  />
                ))}
              </div>
              {rows.map((row, index) => (
                <div key={row.category} className="flex items-center gap-2 text-xs">
                  <span
                    aria-hidden
                    className="size-2 rounded-xs bg-fg-muted"
                    style={{ opacity: 1 - index * 0.17 }}
                  />
                  <span className="min-w-0 flex-1 truncate text-fg-secondary">
                    {t(`memory.process.${row.category}`)}
                  </span>
                  <span className="text-fg-muted tabular">{formatBytes(row.bytes)}</span>
                </div>
              ))}
            </>
          )}
        </PopoverSection>
      }
    >
      <MemoryStick strokeWidth={1.75} />
      {measure ? null : <Hidden space="after">{t('memory.title')}</Hidden>}
      <span className="tabular">{value}</span>
    </StatusItem>
  );
}
