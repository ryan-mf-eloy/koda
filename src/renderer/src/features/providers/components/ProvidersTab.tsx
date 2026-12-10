import { useProviders } from '../store';
import { ProviderDetail } from './ProviderDetail';
import { ProviderList } from './ProviderList';

/** Two-pane: provider list (260px; glyphs only when the page is narrow) + detail. */
export function ProvidersTab() {
  const providers = useProviders((state) => state.providers);
  const selectedId = useProviders((state) => state.selectedId);
  const selected = providers.find((provider) => provider.id === selectedId) ?? providers[0];

  return (
    <div className="@container flex min-h-0 flex-1">
      <ProviderList providers={providers} />
      <div className="flex min-w-0 flex-1 flex-col">
        {selected ? <ProviderDetail key={selected.id} provider={selected} /> : null}
      </div>
    </div>
  );
}
