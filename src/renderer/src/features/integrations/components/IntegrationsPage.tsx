import { Blocks } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { MascotLoader } from '@/design-system/mascots';
import { ComingSoon, Page, PageHeader } from '@/design-system/primitives';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { DEEP_LINK_PARAMS, deepLinkTarget } from '../lib/deep-link';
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
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    void load();
  }, [load]);

  const ready = status === 'ready';

  // `?integration=…&account=…` (from Settings → Git) opens that integration with the account
  // focused, once; the parameters are dropped so closing the drawer stays closed.
  const linkedIntegration = params.get(DEEP_LINK_PARAMS.integration);
  const linkedAccount = params.get(DEEP_LINK_PARAMS.account);
  useEffect(() => {
    if (!ready || !linkedIntegration) return;
    const { integrations, openDrawer, openConnect } = useIntegrations.getState();
    const target = deepLinkTarget(integrations, linkedIntegration, linkedAccount);
    if (target?.kind === 'drawer') openDrawer(target.integrationId, target.accountId);
    else if (target?.kind === 'connect') openConnect(target.integrationId);
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(DEEP_LINK_PARAMS.integration);
        next.delete(DEEP_LINK_PARAMS.account);
        return next;
      },
      { replace: true },
    );
  }, [ready, linkedIntegration, linkedAccount, setParams]);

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
      ) : status === 'unavailable' ? (
        <ComingSoon fill />
      ) : status === 'error' ? (
        <ComingSoon
          fill
          errorKey="core.internal"
          onRetry={() => {
            useIntegrations.setState({ status: 'idle' });
            void load();
          }}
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
