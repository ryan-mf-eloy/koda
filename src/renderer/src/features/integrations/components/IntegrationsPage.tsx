import { Blocks, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Page, PageBody, PageHeader, SearchInput, Tabs } from '@/design-system/primitives';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useIntegrations } from '../store';
import type { CategoryFilter, IntegrationsTab } from '../lib/filter';
import { AddMcpServerDialog } from './AddMcpServerDialog';
import { CatalogView } from './CatalogView';
import { ConnectDialog } from './ConnectDialog';
import { IntegrationDrawer } from './IntegrationDrawer';
import { IntegrationsSidePanel } from './IntegrationsSidePanel';
import { IntegrationsSkeleton } from './IntegrationsSkeleton';
import { McpServersPanel } from './McpServersPanel';

/** `/integrations`: catalog of tools agents can use, plus MCP servers. */
export function IntegrationsPage() {
  const { t } = useTranslation('integrations');
  usePageTab({ title: t('title'), icon: <Blocks strokeWidth={1.75} /> });

  const status = useIntegrations((state) => state.status);
  const load = useIntegrations((state) => state.load);
  const integrations = useIntegrations((state) => state.integrations);
  const servers = useIntegrations((state) => state.mcpServers);
  const setMcpDialogOpen = useIntegrations((state) => state.setMcpDialogOpen);
  const [tab, setTab] = useState<IntegrationsTab>('all');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    void load();
  }, [load]);

  const ready = status === 'ready';
  const setUpCount = integrations.filter((item) => item.status !== 'available').length;

  return (
    <Page>
      <PageHeader
        title={t('title')}
        icon={<Blocks strokeWidth={1.75} />}
        // Long enough to squeeze the title in a narrow window; only shown when there is room.
        description={<span className="hidden xl:inline">{t('description')}</span>}
        actions={
          <>
            <SearchInput
              value={query}
              onValueChange={setQuery}
              placeholder={tab === 'mcp' ? t('searchServers') : t('search')}
              aria-label={t('search')}
              clearLabel={t('common:actions.clear')}
              size="sm"
              containerClassName="w-36 xl:w-48"
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus strokeWidth={1.75} />}
              onClick={() => setMcpDialogOpen(true)}
              aria-label={t('addMcp')}
            >
              {/* Icon only in a narrow window so the page title keeps its room. */}
              <span className="hidden xl:inline">{t('addMcp')}</span>
            </Button>
          </>
        }
        tabs={
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as IntegrationsTab)}
            label={t('title')}
            items={[
              { value: 'all', label: t('tabs.all') },
              {
                value: 'connected',
                label: t('tabs.connected'),
                count: ready ? setUpCount : undefined,
              },
              { value: 'mcp', label: t('tabs.mcp'), count: ready ? servers.length : undefined },
            ]}
          />
        }
      />
      {!ready ? (
        <IntegrationsSkeleton />
      ) : tab === 'mcp' ? (
        <PageBody>
          <McpServersPanel query={query} />
        </PageBody>
      ) : (
        <CatalogView tab={tab} category={category} onCategoryChange={setCategory} query={query} />
      )}
      <IntegrationDrawer />
      <ConnectDialog />
      <AddMcpServerDialog />
      {ready ? (
        <RightPanelContent>
          <IntegrationsSidePanel />
        </RightPanelContent>
      ) : null}
    </Page>
  );
}
