import { useTranslation } from 'react-i18next';
import type { McpServer } from '@/domain';
import {
  Badge,
  DataTable,
  StatusDot,
  Switch,
  Tooltip,
  type DataTableColumn,
} from '@/design-system/primitives';
import { useIntegrations } from '../store';
import { McpRowMenu } from './McpRowMenu';

export interface McpServersTableProps {
  servers: McpServer[];
  onViewLog: (server: McpServer) => void;
}

const dotTone = { running: 'success', stopped: 'neutral', error: 'danger' } as const;

/** Status, name (with its endpoint or last error underneath), transport, tools, on/off and actions. */
export function McpServersTable({ servers, onViewLog }: McpServersTableProps) {
  const { t } = useTranslation('integrations');
  const toggleMcp = useIntegrations((state) => state.toggleMcp);

  const columns: DataTableColumn<McpServer>[] = [
    {
      id: 'status',
      header: <span className="sr-only">{t('mcp.columns.status')}</span>,
      width: 36,
      cell: (server) => (
        <StatusDot tone={dotTone[server.status]} label={t(`mcp.status.${server.status}`)} />
      ),
    },
    {
      id: 'name',
      header: t('mcp.columns.name'),
      sortValue: (server) => server.name,
      cell: (server) => (
        <div className="flex max-w-[45cqw] min-w-0 flex-col py-1.5">
          <span className="font-medium">{server.name}</span>
          {server.status === 'error' && server.error ? (
            <span className="flex min-w-0 items-center gap-2 text-xs text-danger">
              <span className="truncate" title={server.error}>
                {server.error}
              </span>
              <button
                type="button"
                onClick={() => onViewLog(server)}
                className="shrink-0 font-medium underline-offset-2 hover:underline"
              >
                {t('mcp.viewLog')}
              </button>
            </span>
          ) : (
            <Tooltip content={<span className="font-mono">{server.endpoint}</span>}>
              <span className="truncate font-mono text-2xs text-fg-muted">{server.endpoint}</span>
            </Tooltip>
          )}
        </div>
      ),
    },
    {
      id: 'transport',
      header: t('mcp.columns.transport'),
      width: 96,
      cell: (server) => (
        <Badge size="sm" className="font-mono">
          {server.transport}
        </Badge>
      ),
    },
    {
      id: 'tools',
      header: t('mcp.columns.tools'),
      numeric: true,
      width: 72,
      sortValue: (server) => server.toolCount,
      cell: (server) => (server.status === 'error' ? '—' : server.toolCount),
    },
    {
      id: 'enabled',
      header: <span className="sr-only">{t('mcp.columns.enabled')}</span>,
      width: 56,
      cell: (server) => (
        <Switch
          size="sm"
          checked={server.status !== 'stopped'}
          onCheckedChange={() => toggleMcp(server.id)}
          aria-label={t('mcp.toggle', { name: server.name })}
        />
      ),
    },
    {
      id: 'menu',
      header: <span className="sr-only">{t('mcp.columns.actions')}</span>,
      width: 44,
      cell: (server) => <McpRowMenu server={server} onViewLog={onViewLog} />,
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={servers}
      getRowId={(server) => server.id}
      empty={t('mcp.noMatch')}
    />
  );
}
