import { Plus, ServerCog } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { McpServer } from '@/domain';
import { Mascot } from '@/design-system/mascots';
import { Button, EmptyState } from '@/design-system/primitives';
import { useIntegrations } from '../store';
import { McpLogDialog } from './McpLogDialog';
import { McpServersTable } from './McpServersTable';

export interface McpServersPanelProps {
  query: string;
}

const mascot = { seed: 'mcp-empty', shape: 'hex', hue: 200, eyes: 'oval' } as const;

/** MCP servers tab: intro line, table and log viewer. */
export function McpServersPanel({ query }: McpServersPanelProps) {
  const { t } = useTranslation('integrations');
  const servers = useIntegrations((state) => state.mcpServers);
  const setMcpDialogOpen = useIntegrations((state) => state.setMcpDialogOpen);
  const [logFor, setLogFor] = useState<McpServer | null>(null);
  const q = query.trim().toLowerCase();
  const rows = q
    ? servers.filter((server) => `${server.name} ${server.endpoint}`.toLowerCase().includes(q))
    : servers;
  const running = servers.filter((server) => server.status === 'running').length;

  if (servers.length === 0) {
    return (
      <EmptyState
        icon={<Mascot spec={mascot} mood="sleeping" size="xl" />}
        title={t('mcp.emptyTitle')}
        description={t('mcp.emptyDescription')}
        action={
          <Button
            variant="primary"
            icon={<Plus strokeWidth={1.75} />}
            onClick={() => setMcpDialogOpen(true)}
          >
            {t('addMcp')}
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-lg border border-line bg-raised text-fg-muted">
          <ServerCog strokeWidth={1.75} className="size-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="text-sm font-medium">
            {t('mcp.summary', { running, total: servers.length })}
          </p>
          <p className="text-xs text-fg-muted">{t('mcp.intro')}</p>
        </div>
        <Button
          variant="secondary"
          icon={<Plus strokeWidth={1.75} />}
          onClick={() => setMcpDialogOpen(true)}
        >
          {t('addMcp')}
        </Button>
      </div>
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <McpServersTable servers={rows} onViewLog={setLogFor} />
      </div>
      <McpLogDialog server={logFor} onClose={() => setLogFor(null)} />
    </div>
  );
}
