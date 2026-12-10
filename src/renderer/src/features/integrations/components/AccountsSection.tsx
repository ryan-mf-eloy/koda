import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, ID, Integration, IntegrationAccount } from '@/domain';
import { Button, ConfirmDialog, toast } from '@/design-system/primitives';
import { useIntegrations } from '../store';
import { AccountAgentsDialog } from './AccountAgentsDialog';
import { AccountRow } from './AccountRow';
import { DrawerSection } from './DrawerSection';

export interface AccountsSectionProps {
  integration: Integration;
  agents: Agent[];
  /** Account a deep link pointed at: highlighted while the drawer stays open. */
  highlightedId?: ID | null;
}

/** Every signed-in account with its actions, and "Add account". */
export function AccountsSection({ integration, agents, highlightedId }: AccountsSectionProps) {
  const { t } = useTranslation('integrations');
  const openConnect = useIntegrations((state) => state.openConnect);
  const setDefaultAccount = useIntegrations((state) => state.setDefaultAccount);
  const disconnectAccount = useIntegrations((state) => state.disconnectAccount);
  const grantAgents = useIntegrations((state) => state.grantAgents);
  const openDrawer = useIntegrations((state) => state.openDrawer);
  const [agentsFor, setAgentsFor] = useState<IntegrationAccount | null>(null);
  const [removing, setRemoving] = useState<IntegrationAccount | null>(null);

  const disconnect = (account: IntegrationAccount) => {
    const last = integration.accounts.length === 1;
    disconnectAccount(integration.id, account.id);
    if (last) openDrawer(null);
    toast({
      title: last
        ? t('toast.disconnected', { name: integration.name })
        : t('toast.accountRemoved', { account: account.handle }),
    });
  };

  return (
    <DrawerSection title={t('accounts.title')}>
      <ul className="flex flex-col divide-y divide-line">
        {integration.accounts.map((account) => (
          <AccountRow
            key={account.id}
            integration={integration}
            account={account}
            agents={agents}
            highlighted={account.id === highlightedId}
            onReconnect={() =>
              openConnect(integration.id, { kind: 'reconnect', accountId: account.id })
            }
            onSetDefault={() => {
              setDefaultAccount(integration.id, account.id);
              toast({ title: t('toast.defaultSet', { account: account.handle }) });
            }}
            onChooseAgents={() => setAgentsFor(account)}
            onDisconnect={() => setRemoving(account)}
          />
        ))}
      </ul>
      <Button
        size="sm"
        variant="ghost"
        icon={<Plus strokeWidth={1.75} />}
        className="self-start"
        onClick={() => openConnect(integration.id, { kind: 'add' })}
      >
        {t('accounts.add')}
      </Button>
      <AccountAgentsDialog
        account={agentsFor}
        agents={agents}
        onClose={() => setAgentsFor(null)}
        onSave={(agentIds: ID[]) => {
          if (agentsFor) grantAgents(integration.id, agentIds, agentsFor.id);
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('accounts.disconnectTitle', { account: removing?.handle ?? '' })}
        description={t('accounts.disconnectDescription')}
        confirmLabel={t('common:actions.disconnect')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => {
          if (removing) disconnect(removing);
        }}
      />
    </DrawerSection>
  );
}
