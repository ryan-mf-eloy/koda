import { useTranslation } from 'react-i18next';
import type { Agent, ProviderBrand, UsageBreakdownRow, UsageReport } from '@/domain';
import { ModelIcon } from '@/design-system/brands';
import { AgentAvatar } from '@/design-system/mascots';
import { Card, DataTable, type DataTableColumn } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { tokenSplit } from '../lib/report-utils';
import { useFormatters } from '../lib/use-formatters';
import { ShareBar } from '../components/ShareBar';
import { TrendText } from '../components/TrendText';

export interface BreakdownTableProps {
  kind: 'models' | 'agents';
  report: UsageReport;
  rows: UsageBreakdownRow[];
  agents: Agent[];
  selectedId?: string;
  onSelect: (id: string) => void;
}

const BRANDS: ProviderBrand[] = [
  'anthropic',
  'openai',
  'google',
  'xai',
  'openrouter',
  'ollama',
  'mistral',
  'deepseek',
  'custom',
];

function brandOf(modelId: string): ProviderBrand {
  if (modelId.startsWith('claude')) return 'anthropic';
  if (modelId.startsWith('gpt')) return 'openai';
  if (modelId.startsWith('grok')) return 'xai';
  if (modelId.startsWith('gemini')) return 'google';
  return BRANDS.find((b) => modelId.includes(b)) ?? 'ollama';
}

/** Sortable per-model or per-agent numbers; selecting a row drives the detail chart. */
export function BreakdownTable({
  kind,
  report,
  rows,
  agents,
  selectedId,
  onSelect,
}: BreakdownTableProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const split = tokenSplit(report);

  const columns: DataTableColumn<UsageBreakdownRow>[] = [
    {
      id: 'name',
      header: kind === 'models' ? t('table.model') : t('table.agent'),
      sortValue: (row) => row.label,
      cell: (row) => {
        const agent = agents.find((a) => a.id === row.id);
        return (
          <span className="flex min-w-0 items-center gap-2.5 py-1">
            {kind === 'agents' && agent ? (
              <AgentAvatar
                agent={agent}
                size="sm"
                showStatus={false}
                animated={false}
                label={null}
              />
            ) : (
              <ModelIcon
                model={row.id}
                provider={brandOf(row.id)}
                size={16}
                label={null}
                color
                className="shrink-0 text-fg-secondary"
              />
            )}
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm text-fg">{row.label}</span>
              <span
                className={cn('truncate text-xs text-fg-muted', kind === 'models' && 'font-mono')}
              >
                {row.sublabel}
              </span>
            </span>
          </span>
        );
      },
    },
    {
      id: 'requests',
      header: t('table.requests'),
      numeric: true,
      sortValue: (r) => r.requests,
      cell: (r) => f.count(r.requests),
    },
    {
      id: 'input',
      header: t('table.input'),
      numeric: true,
      sortValue: (r) => r.tokens,
      cell: (r) => f.tokens(r.tokens * split.input),
      className: 'text-fg-secondary',
    },
    {
      id: 'output',
      header: t('table.output'),
      numeric: true,
      sortValue: (r) => r.tokens,
      cell: (r) => f.tokens(r.tokens * split.output),
      className: 'text-fg-secondary',
    },
    {
      id: 'cached',
      header: t('table.cached'),
      numeric: true,
      sortValue: (r) => r.tokens,
      cell: (r) => f.tokens(r.tokens * split.cached),
      className: 'text-fg-secondary',
    },
    {
      id: 'cost',
      header: t('table.cost'),
      numeric: true,
      sortValue: (r) => r.costUsd,
      cell: (r) => f.cost(r.costUsd),
    },
    {
      id: 'share',
      header: t('table.share'),
      width: 140,
      sortValue: (r) => r.share,
      cell: (r) => (
        <span className="flex w-full items-center gap-2">
          <ShareBar value={r.share} className="h-1" />
          <span className="w-8 shrink-0 text-right text-xs text-fg-muted tabular">
            {f.percent(r.share)}
          </span>
        </span>
      ),
    },
    {
      id: 'trend',
      header: t('table.trend'),
      align: 'right',
      sortValue: (r) => r.trend,
      cell: (r) => <TrendText value={r.trend} invert />,
    },
  ];

  return (
    <Card className="overflow-hidden">
      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        selectedId={selectedId}
        onRowClick={(row) => onSelect(row.id)}
        defaultSort={{ id: 'cost', direction: 'desc' }}
      />
    </Card>
  );
}
