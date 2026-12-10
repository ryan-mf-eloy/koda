import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { PageBody } from '@/design-system/primitives';
import { Reveal } from '@/design-system/motion';
import { useProviders } from '../store';
import { ProviderRow } from './ProviderRow';

/** Providers in the catalog language: connected first, then the ones you can add. */
export function ProviderCatalog() {
  const { t } = useTranslation('providers');
  const providers = useProviders((state) => state.providers);
  const groups: { id: string; title: string; items: Provider[] }[] = [
    {
      id: 'active',
      title: t('list.active'),
      items: providers.filter((provider) => provider.status !== 'disconnected'),
    },
    {
      id: 'available',
      title: t('list.available'),
      items: providers.filter((provider) => provider.status === 'disconnected'),
    },
  ].filter((group) => group.items.length > 0);

  return (
    <PageBody maxWidth="lg" className="@container flex flex-col gap-10 px-8 pt-8 pb-12">
      {groups.map((group, index) => (
        <Reveal key={group.id} index={index}>
          <section aria-labelledby={`providers-${group.id}`} className="flex flex-col gap-3">
            <h2 id={`providers-${group.id}`} className="text-lg font-medium">
              {group.title}
            </h2>
            <ul className="grid grid-cols-1 gap-x-10 gap-y-1 @2xl:grid-cols-2">
              {group.items.map((provider) => (
                <li key={provider.id} className="min-w-0">
                  <ProviderRow provider={provider} />
                </li>
              ))}
            </ul>
          </section>
        </Reveal>
      ))}
    </PageBody>
  );
}
