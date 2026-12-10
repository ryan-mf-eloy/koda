import { MemoryStick } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatBytes, formatPercent } from '@/shared/lib/format';
import { PopoverSection } from './PopoverSection';
import { Hidden, StatusItem } from './StatusItem';

export interface MemoryItemProps {
  bytes: number;
  measure?: boolean;
}

/** How the app's memory splits across its processes. */
const breakdown = [
  { id: 'agents', share: 0.34 },
  { id: 'renderer', share: 0.27 },
  { id: 'lsp', share: 0.18 },
  { id: 'main', share: 0.12 },
  { id: 'terminals', share: 0.09 },
] as const;

/** `1.2 GB` of memory in use, broken down per process in the popover. */
export function MemoryItem({ bytes, measure }: MemoryItemProps) {
  const { t } = useTranslation('statusbar');
  const value = formatBytes(bytes);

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
          <div className="flex h-1.5 overflow-hidden rounded-full bg-active">
            {breakdown.map(({ id, share }, index) => (
              <span
                key={id}
                className="h-full border-r border-overlay bg-fg-muted last:border-r-0"
                style={{ width: formatPercent(share), opacity: 1 - index * 0.17 }}
              />
            ))}
          </div>
          {breakdown.map(({ id, share }, index) => (
            <div key={id} className="flex items-center gap-2 text-xs">
              <span
                aria-hidden
                className="size-2 rounded-xs bg-fg-muted"
                style={{ opacity: 1 - index * 0.17 }}
              />
              <span className="min-w-0 flex-1 truncate text-fg-secondary">
                {t(`memory.process.${id}`)}
              </span>
              <span className="text-fg-muted tabular">{formatBytes(bytes * share)}</span>
            </div>
          ))}
        </PopoverSection>
      }
    >
      <MemoryStick strokeWidth={1.75} />
      {measure ? null : <Hidden space="after">{t('memory.title')}</Hidden>}
      <span className="tabular">{value}</span>
    </StatusItem>
  );
}
