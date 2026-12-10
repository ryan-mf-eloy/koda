import { useTranslation } from 'react-i18next';
import type { Agent, Model, SessionUsageRow } from '@/domain';
import { ModelIcon } from '@/design-system/brands';
import { AgentAvatar } from '@/design-system/mascots';
import { DataTable, Timestamp, type DataTableColumn } from '@/design-system/primitives';
import { formatDuration } from '@/shared/lib/format';
import { useFormatters } from '../lib/use-formatters';
import { SessionStatusBadge } from './SessionStatusBadge';

export interface SessionsTableProps {
  rows: SessionUsageRow[];
  agents: Agent[];
  models: Model[];
  selectedId?: string;
  onOpen: (id: string) => void;
}

export function SessionsTable({ rows, agents, models, selectedId, onOpen }: SessionsTableProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();

  const columns: DataTableColumn<SessionUsageRow>[] = [
    {
      id: 'title',
      header: t('sessions.columns.title'),
      // Takes the leftover width; `w-0 min-w-full` keeps long titles from widening the table.
      width: '100%',
      sortValue: (s) => s.title,
      cell: (s) => (
        <span className="flex w-0 min-w-full flex-col py-1 leading-tight">
          <span className="truncate" title={s.title}>
            {s.title}
          </span>
          <span className="flex min-w-0 items-center gap-1 text-xs text-fg-muted">
            <ModelIcon model={s.modelId} size={14} label={null} color className="shrink-0" />
            <span className="truncate">
              {models.find((m) => m.id === s.modelId)?.name ?? s.modelId}
            </span>
          </span>
        </span>
      ),
    },
    {
      id: 'agent',
      header: t('sessions.columns.agent'),
      sortValue: (s) => s.agentId,
      cell: (s) => {
        const agent = agents.find((a) => a.id === s.agentId);
        return (
          <span className="flex items-center gap-2">
            {agent ? (
              <AgentAvatar
                agent={agent}
                size="sm"
                showStatus={false}
                animated={false}
                label={null}
              />
            ) : null}
            <span className="text-fg-secondary">{agent?.name ?? s.agentId}</span>
          </span>
        );
      },
    },
    {
      id: 'started',
      header: t('sessions.columns.started'),
      align: 'right',
      sortValue: (s) => s.startedAt,
      cell: (s) => <Timestamp date={s.startedAt} className="text-xs text-fg-muted" />,
    },
    {
      id: 'duration',
      header: t('sessions.columns.duration'),
      numeric: true,
      sortValue: (s) => s.durationSeconds,
      cell: (s) => formatDuration(s.durationSeconds),
    },
    {
      id: 'tokens',
      header: t('sessions.columns.tokens'),
      numeric: true,
      sortValue: (s) => s.tokens,
      cell: (s) => f.tokens(s.tokens),
    },
    {
      id: 'cost',
      header: t('sessions.columns.cost'),
      numeric: true,
      sortValue: (s) => s.costUsd,
      cell: (s) => f.cost(s.costUsd),
    },
    {
      id: 'status',
      header: t('sessions.columns.status'),
      sortValue: (s) => s.status,
      cell: (s) => <SessionStatusBadge status={s.status} />,
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowId={(s) => s.id}
      selectedId={selectedId}
      onRowClick={(s) => onOpen(s.id)}
      defaultSort={{ id: 'started', direction: 'desc' }}
      empty={t('sessions.empty')}
    />
  );
}
