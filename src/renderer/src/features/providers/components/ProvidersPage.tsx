import { Cpu, Plus } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Page, PageHeader, Tabs } from '@/design-system/primitives';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { allModels, useProviders, type ProvidersTab as Tab } from '../store';
import { AddProviderDialog } from './AddProviderDialog';
import { DefaultsTab } from './DefaultsTab';
import { ModelDrawer } from './ModelDrawer';
import { ModelsTab } from './ModelsTab';
import { ProvidersSidePanel } from './ProvidersSidePanel';
import { ProvidersSkeleton } from './ProvidersSkeleton';
import { ProvidersTab } from './ProvidersTab';

/** `/providers` ("Models"): providers, every model, and defaults per kind of work. */
export function ProvidersPage() {
  const { t } = useTranslation('providers');
  usePageTab({ title: t('title'), icon: <Cpu strokeWidth={1.75} /> });

  const status = useProviders((state) => state.status);
  const load = useProviders((state) => state.load);
  const tab = useProviders((state) => state.tab);
  const setTab = useProviders((state) => state.setTab);
  const setAddOpen = useProviders((state) => state.setAddOpen);
  const providers = useProviders((state) => state.providers);
  const ready = status === 'ready';
  const modelCount = allModels(providers).length;

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Page>
      <PageHeader
        title={t('title')}
        icon={<Cpu strokeWidth={1.75} />}
        // Long enough to squeeze the title in a narrow window; only shown when there is room.
        description={<span className="hidden xl:inline">{t('description')}</span>}
        actions={
          <Button
            size="sm"
            variant="primary"
            icon={<Plus strokeWidth={1.75} />}
            onClick={() => setAddOpen(true)}
          >
            {t('addProvider')}
          </Button>
        }
        tabs={
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as Tab)}
            label={t('title')}
            items={[
              {
                value: 'providers',
                label: t('tabs.providers'),
                count: ready ? providers.length : undefined,
              },
              { value: 'models', label: t('tabs.models'), count: ready ? modelCount : undefined },
              { value: 'defaults', label: t('tabs.defaults') },
            ]}
          />
        }
      />
      {!ready ? (
        <ProvidersSkeleton />
      ) : tab === 'providers' ? (
        <ProvidersTab />
      ) : tab === 'models' ? (
        <ModelsTab />
      ) : (
        <DefaultsTab />
      )}
      <ModelDrawer />
      <AddProviderDialog />
      {ready ? (
        <RightPanelContent>
          <ProvidersSidePanel />
        </RightPanelContent>
      ) : null}
    </Page>
  );
}
