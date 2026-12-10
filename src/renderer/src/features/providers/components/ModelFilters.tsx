import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { IconButton, SearchInput, Select } from '@/design-system/primitives';
import {
  capabilities,
  tiers,
  type ModelFilter,
  type ModelSort,
  type ModelSortKey,
} from '../lib/models';

export interface ModelFiltersProps {
  providers: Provider[];
  filter: ModelFilter;
  onFilterChange: (filter: ModelFilter) => void;
  sort: ModelSort;
  onSortChange: (sort: ModelSort) => void;
  count: number;
}

const sortKeys: ModelSortKey[] = ['name', 'input', 'output', 'context'];

/** Search, provider / capability / tier filters and sort for the Models tab. */
export function ModelFilters({
  providers,
  filter,
  onFilterChange,
  sort,
  onSortChange,
  count,
}: ModelFiltersProps) {
  const { t } = useTranslation('providers');
  const set = (patch: Partial<ModelFilter>) => onFilterChange({ ...filter, ...patch });

  return (
    <>
      <SearchInput
        size="sm"
        value={filter.query}
        onValueChange={(query) => set({ query })}
        placeholder={t('models.search')}
        aria-label={t('models.search')}
        clearLabel={t('common:actions.clear')}
        containerClassName="w-56"
      />
      <Select
        size="sm"
        aria-label={t('models.filters.provider')}
        value={filter.providerId}
        onValueChange={(providerId) => set({ providerId })}
        className="w-40"
        options={[
          { value: 'all', label: t('models.filters.allProviders') },
          ...providers.map((provider) => ({ value: provider.id, label: provider.name })),
        ]}
      />
      <Select
        size="sm"
        aria-label={t('models.filters.capability')}
        value={filter.capability}
        onValueChange={(capability) => set({ capability: capability as ModelFilter['capability'] })}
        className="w-40"
        options={[
          { value: 'all', label: t('models.filters.anyCapability') },
          ...capabilities.map((capability) => ({
            value: capability,
            label: t(`capability.${capability}`),
          })),
        ]}
      />
      <Select
        size="sm"
        aria-label={t('models.filters.tier')}
        value={filter.tier}
        onValueChange={(tier) => set({ tier: tier as ModelFilter['tier'] })}
        className="w-32"
        options={[
          { value: 'all', label: t('models.filters.anyTier') },
          ...tiers.map((tier) => ({ value: tier, label: t(`tier.${tier}`) })),
        ]}
      />
      <span className="ml-auto shrink-0 text-xs whitespace-nowrap text-fg-muted tabular">
        {t('models.count', { count })}
      </span>
      <Select
        size="sm"
        aria-label={t('models.sort.label')}
        value={sort.key}
        onValueChange={(key) => onSortChange({ ...sort, key: key as ModelSortKey })}
        className="w-40"
        options={sortKeys.map((key) => ({ value: key, label: t(`models.sort.${key}`) }))}
      />
      <IconButton
        size="sm"
        variant="ghost"
        label={sort.direction === 'asc' ? t('models.sort.asc') : t('models.sort.desc')}
        onClick={() =>
          onSortChange({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' })
        }
      >
        {sort.direction === 'asc' ? (
          <ArrowUpNarrowWide strokeWidth={1.75} />
        ) : (
          <ArrowDownWideNarrow strokeWidth={1.75} />
        )}
      </IconButton>
    </>
  );
}
