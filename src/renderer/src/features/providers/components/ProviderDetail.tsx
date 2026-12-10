import type { Provider } from '@/domain';
import { PageBody } from '@/design-system/primitives';
import { ConnectionCard } from './ConnectionCard';
import { LocalConnectionCard } from './LocalConnectionCard';
import { ModelsCard } from './ModelsCard';
import { NotConnectedState } from './NotConnectedState';
import { ProviderHeader } from './ProviderHeader';
import { UsageCard } from './UsageCard';

export interface ProviderDetailProps {
  provider: Provider;
}

/** Right pane of the Providers tab, with a designed state per provider status. */
export function ProviderDetail({ provider }: ProviderDetailProps) {
  if (provider.status === 'disconnected') {
    return (
      <PageBody maxWidth="md">
        <NotConnectedState key={provider.id} provider={provider} />
      </PageBody>
    );
  }

  return (
    <PageBody maxWidth="md" className="flex flex-col gap-4">
      <ProviderHeader provider={provider} />
      {provider.auth === 'local' ? (
        <LocalConnectionCard key={provider.id} provider={provider} />
      ) : (
        <ConnectionCard key={provider.id} provider={provider} />
      )}
      <UsageCard provider={provider} />
      <ModelsCard key={`models-${provider.id}`} provider={provider} />
    </PageBody>
  );
}
