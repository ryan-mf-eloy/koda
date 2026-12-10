import { Download, FileSpreadsheet, Image } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UsageReport } from '@/domain';
import { Button, Menu, MenuItem, toast } from '@/design-system/primitives';
import { toCsv } from '../lib/report-utils';

export interface ExportMenuProps {
  report?: UsageReport;
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** CSV is a real download of the visible series; PNG is simulated in this phase. */
export function ExportMenu({ report }: ExportMenuProps) {
  const { t } = useTranslation('reports');
  const file = `koda-usage-${report?.range ?? ''}`;

  return (
    <Menu
      align="end"
      trigger={
        <Button
          size="sm"
          variant="secondary"
          disabled={!report}
          icon={<Download strokeWidth={1.75} className="size-4" />}
        >
          <span className="sr-only @3xl/reports:not-sr-only">{t('common:actions.export')}</span>
        </Button>
      }
    >
      <MenuItem
        icon={<FileSpreadsheet strokeWidth={1.75} className="size-4" />}
        onSelect={() => {
          if (!report) return;
          download(`${file}.csv`, toCsv(report), 'text/csv');
          toast({ title: t('export.done', { file: `${file}.csv` }), tone: 'success' });
        }}
      >
        {t('export.csv')}
      </MenuItem>
      <MenuItem
        icon={<Image strokeWidth={1.75} className="size-4" />}
        onSelect={() =>
          toast({ title: t('export.done', { file: `${file}.png` }), tone: 'success' })
        }
      >
        {t('export.png')}
      </MenuItem>
    </Menu>
  );
}
