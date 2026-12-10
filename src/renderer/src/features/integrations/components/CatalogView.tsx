import { useTranslation } from 'react-i18next';
import { Mascot } from '@/design-system/mascots';
import { EmptyState, PageBody } from '@/design-system/primitives';
import {
  categoryCounts,
  filterIntegrations,
  isSetUp,
  type CategoryFilter,
  type IntegrationsTab,
} from '../lib/filter';
import { useCatalogText } from '../lib/use-catalog-text';
import { useIntegrations } from '../store';
import { CatalogGrid } from './CatalogGrid';
import { CategoryRail } from './CategoryRail';
import { ConnectedStrip } from './ConnectedStrip';
import { NoResults } from './NoResults';

export interface CatalogViewProps {
  tab: Exclude<IntegrationsTab, 'mcp'>;
  category: CategoryFilter;
  onCategoryChange: (category: CategoryFilter) => void;
  query: string;
}

const sleepy = {
  seed: 'integrations-none',
  shape: 'cloud',
  hue: 'mint',
  accessory: 'none',
} as const;

/** Category rail + connected strip + catalog grid (All and Connected tabs). */
export function CatalogView({ tab, category, onCategoryChange, query }: CatalogViewProps) {
  const { t } = useTranslation('integrations');
  const text = useCatalogText();
  const served = useIntegrations((state) => state.integrations);
  // Search matches the description the user actually reads, in their language.
  const integrations = served.map((item) => ({ ...item, description: text.description(item) }));
  const agents = useIntegrations((state) => state.agents);
  const filtered = filterIntegrations(integrations, { tab, category, query });
  const counts = categoryCounts(integrations, { tab, query });
  const showStrip = tab === 'all' && category === 'all' && !query.trim();
  const setUp = integrations.filter(isSetUp);

  return (
    <div className="flex min-h-0 flex-1">
      <CategoryRail value={category} onValueChange={onCategoryChange} counts={counts} />
      <PageBody className="flex flex-col gap-6">
        {showStrip ? <ConnectedStrip integrations={setUp} agents={agents} /> : null}
        {filtered.length > 0 ? (
          <section aria-labelledby="catalog-heading" className="flex flex-col gap-2">
            <h2 id="catalog-heading" className="text-2xs font-medium text-fg-muted">
              {tab === 'connected'
                ? t('connectedHeading', { count: filtered.length })
                : category === 'all'
                  ? t('catalogHeading', { count: filtered.length })
                  : t('categoryHeading', {
                      category: t(`categories.${category}`),
                      count: filtered.length,
                    })}
            </h2>
            <CatalogGrid integrations={filtered} agents={agents} />
          </section>
        ) : query.trim() ? (
          <NoResults query={query} />
        ) : (
          <EmptyState
            icon={<Mascot spec={sleepy} mood="sleeping" size="xl" />}
            title={t(tab === 'connected' ? 'emptyConnected.title' : 'emptyCategory.title')}
            description={t(
              tab === 'connected' ? 'emptyConnected.description' : 'emptyCategory.description',
            )}
          />
        )}
      </PageBody>
    </div>
  );
}
