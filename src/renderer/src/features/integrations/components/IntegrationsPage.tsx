import { Blocks } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MascotLoader } from '@/design-system/mascots';
import { Page, PageHeader } from '@/design-system/primitives';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import type { CatalogFilter } from '../lib/filter';
import { useIntegrations } from '../store';
import { AddMcpServerDialog } from './AddMcpServerDialog';
import { CatalogView } from './CatalogView';
import { ConnectDialog } from './ConnectDialog';
import { IntegrationDrawer } from './IntegrationDrawer';
import { IntegrationsSidePanel } from './IntegrationsSidePanel';
import { McpLogDialog } from './McpLogDialog';

/** `/integrations`: the catalog of apps and MCP servers agents can use. */
export function IntegrationsPage() {
  const { t } = useTranslation('integrations');
  usePageTab({ title: t('title'), icon: <Blocks strokeWidth={1.75} /> });

  const status = useIntegrations((state) => state.status);
  const load = useIntegrations((state) => state.load);
  const logServer = useIntegrations((state) =>
    state.mcpServers.find((server) => server.id === state.logId),
  );
  const openLog = useIntegrations((state) => state.openLog);
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    void load();
  }, [load]);

  const ready = status === 'ready';

  return (
    <Page>
      <PageHeader
        title={t('title')}
        icon={<Blocks strokeWidth={1.75} />}
        description={t('description')}
      />
      {ready ? (
        <CatalogView
          filter={filter}
          onFilterChange={setFilter}
          query={query}
          onQueryChange={setQuery}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center">
          <MascotLoader variant="page" label={t('loading')} />
        </div>
      )}
      <IntegrationDrawer />
      <ConnectDialog />
      <AddMcpServerDialog />
      <McpLogDialog server={logServer ?? null} onClose={() => openLog(null)} />
      {ready ? (
        <RightPanelContent>
          <IntegrationsSidePanel />
        </RightPanelContent>
      ) : null}
    </Page>
  );
}
