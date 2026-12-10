import { ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { Button, PageBody } from '@/design-system/primitives';
import { useProviders } from '../store';
import { ConnectionCard } from './ConnectionCard';
import { LocalConnectionCard } from './LocalConnectionCard';
import { ModelsSection } from './ModelsSection';
import { NotConnectedState } from './NotConnectedState';
import { ProviderHeader } from './ProviderHeader';
import { UsageCard } from './UsageCard';

export interface ProviderDetailProps {
  provider: Provider;
}

/** One provider: connection, usage limits and its models, with a designed state per status. */
export function ProviderDetail({ provider }: ProviderDetailProps) {
  const { t } = useTranslation('providers');
  const select = useProviders((state) => state.select);
  const back = (
    <Button
      size="sm"
      variant="ghost"
      icon={<ChevronLeft strokeWidth={1.75} />}
      className="-ml-2 self-start text-fg-muted"
      onClick={() => select(null)}
    >
      {t('detail.back')}
    </Button>
  );

  if (provider.status === 'disconnected') {
    return (
      <PageBody maxWidth="md" className="flex flex-col gap-2 px-8 pt-6">
        {back}
        <NotConnectedState key={provider.id} provider={provider} />
      </PageBody>
    );
  }

  return (
    <PageBody maxWidth="md" className="flex flex-col gap-6 px-8 pt-6 pb-12">
      <div className="flex flex-col gap-3">
        {back}
        <ProviderHeader provider={provider} />
      </div>
      {provider.auth === 'local' ? (
        <LocalConnectionCard key={provider.id} provider={provider} />
      ) : (
        <ConnectionCard key={provider.id} provider={provider} />
      )}
      <UsageCard provider={provider} />
      <ModelsSection key={`models-${provider.id}`} provider={provider} />
    </PageBody>
  );
}
