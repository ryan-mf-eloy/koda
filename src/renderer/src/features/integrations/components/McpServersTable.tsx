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

/** Status, name, transport, endpoint, tools, on/off and actions for each MCP server. */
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
        <div className="flex flex-col py-1.5">
          <span className="font-medium">{server.name}</span>
          {server.status === 'error' && server.error ? (
            <span className="flex items-center gap-2 text-xs text-danger">
              <span className="truncate">{server.error}</span>
              <button
                type="button"
                onClick={() => onViewLog(server)}
                className="shrink-0 font-medium underline-offset-2 hover:underline"
              >
                {t('mcp.viewLog')}
              </button>
            </span>
          ) : null}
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
      id: 'endpoint',
      header: t('mcp.columns.endpoint'),
      cell: (server) => (
        <Tooltip content={<span className="font-mono">{server.endpoint}</span>}>
          <span className="block max-w-72 truncate font-mono text-xs text-fg-secondary">
            {server.endpoint}
          </span>
        </Tooltip>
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
