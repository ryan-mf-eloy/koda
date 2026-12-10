import { useProviders } from '../store';
import { ProviderCatalog } from './ProviderCatalog';
import { ProviderDetail } from './ProviderDetail';

/** Every provider as a row; picking one opens its detail in place. */
export function ProvidersTab() {
  const providers = useProviders((state) => state.providers);
  const selectedId = useProviders((state) => state.selectedId);
  const selected = providers.find((provider) => provider.id === selectedId);

  return selected ? <ProviderDetail key={selected.id} provider={selected} /> : <ProviderCatalog />;
}
