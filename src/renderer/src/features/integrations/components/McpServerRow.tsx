import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { McpServer } from '@/domain';
import { Button, toast } from '@/design-system/primitives';
import { pillAction } from '../lib/pill';
import { useIntegrations } from '../store';
import { BrandTile } from './BrandTile';
import { CatalogRow } from './CatalogRow';
import { McpRowMenu } from './McpRowMenu';

export interface McpServerRowProps {
  server: McpServer;
}

/** An MCP server in the catalog language: Start, View log, or a quiet "✓ Running". */
export function McpServerRow({ server }: McpServerRowProps) {
  const { t } = useTranslation('integrations');
  const toggleMcp = useIntegrations((state) => state.toggleMcp);
  const openLog = useIntegrations((state) => state.openLog);

  const description =
    server.status === 'error'
      ? (server.error ?? t('mcp.status.error'))
      : server.status === 'stopped'
        ? t('mcpRow.stopped', { endpoint: server.endpoint })
        : t('mcpRow.running', { count: server.toolCount, endpoint: server.endpoint });

  return (
    <CatalogRow
      tile={<BrandTile brand={server.id} size="lg" />}
      name={server.name}
      description={<span title={server.endpoint}>{description}</span>}
      tone={server.status === 'error' ? 'danger' : undefined}
      onOpen={() => openLog(server.id)}
      openLabel={t('mcpRow.openLabel', { name: server.name })}
      extra={<McpRowMenu server={server} onViewLog={(item) => openLog(item.id)} />}
      action={
        server.status === 'error' ? (
          <Button
            size="sm"
            variant="secondary"
            className={pillAction}
            onClick={() => openLog(server.id)}
          >
            {t('mcp.viewLog')}
          </Button>
        ) : server.status === 'stopped' ? (
          <Button
            size="sm"
            variant="secondary"
            className={pillAction}
            onClick={() => {
              toggleMcp(server.id);
              toast({ tone: 'success', title: t('toast.mcpStarted', { name: server.name }) });
            }}
            aria-label={t('mcpRow.startLabel', { name: server.name })}
          >
            {t('mcpRow.start')}
          </Button>
        ) : (
          <span className="pointer-events-none flex items-center gap-1.5 px-2 text-sm text-fg-muted">
            <Check strokeWidth={2} className="size-3.5" aria-hidden />
            {t('mcp.status.running')}
          </span>
        )
      }
    />
  );
}
