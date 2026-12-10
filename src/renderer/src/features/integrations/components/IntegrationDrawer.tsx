import { RefreshCw, TriangleAlert, Unplug, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  ConfirmDialog,
  Drawer,
  DrawerClose,
  IconButton,
  toast,
} from '@/design-system/primitives';
import { useIntegrations } from '../store';
import { ActivitySection } from './ActivitySection';
import { AgentAccessSection } from './AgentAccessSection';
import { BrandTile } from './BrandTile';
import { IntegrationStatusBadge } from './IntegrationStatusBadge';
import { PermissionsSection } from './PermissionsSection';

/** Detail sheet for a connected integration: permissions, agent access and activity. */
export function IntegrationDrawer() {
  const { t } = useTranslation('integrations');
  const drawerId = useIntegrations((state) => state.drawerId);
  const integration = useIntegrations((state) =>
    state.integrations.find((item) => item.id === state.drawerId),
  );
  const agents = useIntegrations((state) => state.agents);
  const openDrawer = useIntegrations((state) => state.openDrawer);
  const openConnect = useIntegrations((state) => state.openConnect);
  const disconnect = useIntegrations((state) => state.disconnect);
  const [confirming, setConfirming] = useState(false);
  const open = drawerId !== null && integration !== undefined && integration.status !== 'available';

  const onDisconnect = () => {
    if (!integration) return;
    disconnect(integration.id);
    openDrawer(null);
    toast({ title: t('toast.disconnected', { name: integration.name }) });
  };

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={(next) => !next && openDrawer(null)}
        title={integration?.name}
        width={460}
        closeLabel={t('common:actions.close')}
        bodyClassName="flex flex-col gap-6 p-4"
        header={
          integration ? (
            <header className="flex items-center gap-3 border-b border-line px-4 py-3">
              <BrandTile brand={integration.brand} size="lg" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex items-center gap-2">
                  <span className="truncate text-base font-medium">{integration.name}</span>
                  <IntegrationStatusBadge status={integration.status} size="sm" />
                </div>
                <span className="truncate text-xs text-fg-muted">{integration.account}</span>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon={<Unplug strokeWidth={1.75} />}
                className="text-danger hover:bg-danger-soft hover:text-danger"
                onClick={() => setConfirming(true)}
              >
                {t('common:actions.disconnect')}
              </Button>
              <DrawerClose asChild>
                <IconButton label={t('common:actions.close')} size="sm" className="-mr-1">
                  <X strokeWidth={1.75} />
                </IconButton>
              </DrawerClose>
            </header>
          ) : undefined
        }
      >
        {integration ? (
          <>
            {integration.status === 'needs-attention' ? (
              <div className="flex items-start gap-2.5 rounded-lg border border-warning-line bg-warning-soft p-3">
                <TriangleAlert strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-medium">{t('attention.title')}</span>
                  <span className="text-xs text-fg-secondary">
                    {t('attention.description', { name: integration.name })}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<RefreshCw strokeWidth={1.75} />}
                  onClick={() => openConnect(integration.id)}
                >
                  {t('attention.reconnect')}
                </Button>
              </div>
            ) : null}
            <PermissionsSection integration={integration} />
            <AgentAccessSection integration={integration} agents={agents} />
            <ActivitySection integration={integration} agents={agents} />
          </>
        ) : null}
      </Drawer>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('disconnectConfirm.title', { name: integration?.name })}
        description={t('disconnectConfirm.description')}
        confirmLabel={t('common:actions.disconnect')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={onDisconnect}
      />
    </>
  );
}
