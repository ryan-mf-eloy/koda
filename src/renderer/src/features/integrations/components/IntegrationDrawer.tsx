import { Unplug, X } from 'lucide-react';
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
import { AccountsSection } from './AccountsSection';
import { ActivitySection } from './ActivitySection';
import { AgentAccessSection } from './AgentAccessSection';
import { BrandTile } from './BrandTile';
import { PermissionsSection } from './PermissionsSection';

/** Detail sheet for a connected integration: accounts, permissions, agent access and activity. */
export function IntegrationDrawer() {
  const { t } = useTranslation('integrations');
  const drawerId = useIntegrations((state) => state.drawerId);
  const integration = useIntegrations((state) =>
    state.integrations.find((item) => item.id === state.drawerId),
  );
  const agents = useIntegrations((state) => state.agents);
  const openDrawer = useIntegrations((state) => state.openDrawer);
  const focusAccountId = useIntegrations((state) => state.focusAccountId);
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
        width={480}
        closeLabel={t('common:actions.close')}
        bodyClassName="flex flex-col gap-8 px-5 py-5"
        onOpenAutoFocus={(event) => {
          // A deep link lands on the account: on Reconnect when it needs a new sign-in, else on
          // its actions menu.
          const account = integration?.accounts.find((item) => item.id === focusAccountId);
          if (!account) return;
          const row = document.querySelector<HTMLElement>(
            `[data-account="${CSS.escape(account.id)}"]`,
          );
          const buttons = [...(row?.querySelectorAll<HTMLElement>('button') ?? [])];
          const target = account.status === 'connected' ? buttons.at(-1) : buttons[0];
          if (!row || !target) return;
          event.preventDefault();
          target.focus();
          row.scrollIntoView({ block: 'nearest' });
        }}
        header={
          integration ? (
            <header className="flex items-center gap-3.5 px-5 pt-5 pb-1">
              <BrandTile brand={integration.brand} size="lg" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-lg font-medium">{integration.name}</span>
                <span className="truncate text-sm text-fg-secondary">
                  {t('drawer.summary', {
                    accounts: t('accounts.count', { count: integration.accounts.length }),
                    agents: t('drawer.agentsCount', { count: integration.agentIds.length }),
                  })}
                </span>
              </div>
              <DrawerClose asChild>
                <IconButton
                  label={t('common:actions.close')}
                  size="sm"
                  className="-mr-1 self-start"
                >
                  <X strokeWidth={1.75} />
                </IconButton>
              </DrawerClose>
            </header>
          ) : undefined
        }
        footer={
          integration ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<Unplug strokeWidth={1.75} />}
              className="mr-auto text-danger hover:bg-danger-soft hover:text-danger"
              onClick={() => setConfirming(true)}
            >
              {integration.accounts.length > 1
                ? t('drawer.disconnectAll')
                : t('common:actions.disconnect')}
            </Button>
          ) : undefined
        }
      >
        {integration ? (
          <>
            <AccountsSection
              integration={integration}
              agents={agents}
              highlightedId={focusAccountId}
            />
            <AgentAccessSection integration={integration} agents={agents} />
            <PermissionsSection integration={integration} />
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
