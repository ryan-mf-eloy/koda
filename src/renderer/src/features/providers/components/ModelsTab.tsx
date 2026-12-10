import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageBody, PageToolbar } from '@/design-system/primitives';
import {
  emptyFilter,
  filterModels,
  sortModels,
  type ModelFilter,
  type ModelSort,
} from '../lib/models';
import { allModels, useProviders } from '../store';
import { ModelFilters } from './ModelFilters';
import { ModelsTable } from './ModelsTable';

/** Every model across providers with search, filters and sort. */
export function ModelsTab() {
  const { t } = useTranslation('providers');
  const providers = useProviders((state) => state.providers);
  const [filter, setFilter] = useState<ModelFilter>(emptyFilter);
  const [sort, setSort] = useState<ModelSort>({ key: 'name', direction: 'asc' });

  const rows = useMemo(() => {
    const names = Object.fromEntries(providers.map((provider) => [provider.id, provider.name]));
    return sortModels(filterModels(allModels(providers), filter, names), sort);
  }, [providers, filter, sort]);

  return (
    <>
      <PageToolbar className="h-12">
        <ModelFilters
          providers={providers}
          filter={filter}
          onFilterChange={setFilter}
          sort={sort}
          onSortChange={setSort}
          count={rows.length}
        />
      </PageToolbar>
      <PageBody padded={false}>
        <ModelsTable models={rows} empty={t('models.noMatch')} />
      </PageBody>
    </>
  );
}
