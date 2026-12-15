import { ExternalLink, Radio } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, toast } from '@/design-system/primitives';
import { ON_MOCK_CORE } from '@/services';
import { PopoverSection } from './PopoverSection';
import { Hidden, StatusItem } from './StatusItem';

export interface PortsItemProps {
  /** `null` when the Core does not list ports (L22 §5.1): "—". */
  ports: { port: number; label: string }[] | null;
  measure?: boolean;
}

/** Open ports count; the popover maps each port to its label with an Open action. */
export function PortsItem({ ports: known, measure }: PortsItemProps) {
  const { t } = useTranslation('statusbar');
  const ports = known ?? [];

  return (
    <StatusItem
      measure={measure}
      align="end"
      popover={
        <PopoverSection title={t('ports.title')} className="flex flex-col gap-0.5 px-1.5 pb-1.5">
          {ports.map(({ port, label }) => (
            <div
              key={port}
              className="flex items-center gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-hover"
            >
              <span className="w-12 font-mono text-fg tabular">:{port}</span>
              <span className="min-w-0 flex-1 truncate text-fg-secondary">{label}</span>
              {/* Opening a port needs `status.openPort` (M8): the web demo only says it opens. */}
              <Button
                size="sm"
                variant="ghost"
                disabled={!ON_MOCK_CORE}
                title={ON_MOCK_CORE ? undefined : t('common:coming_soon')}
                icon={<ExternalLink strokeWidth={1.75} />}
                onClick={() => toast({ title: t('ports.opened', { port }), duration: 2000 })}
              >
                {t('ports.open')}
              </Button>
            </div>
          ))}
        </PopoverSection>
      }
    >
      <Radio strokeWidth={1.75} />
      <span className="tabular">{known === null ? '—' : ports.length}</span>
      {measure ? null : <Hidden space="before">{t('ports.unit', { count: ports.length })}</Hidden>}
    </StatusItem>
  );
}
