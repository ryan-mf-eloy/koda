import { createElement } from 'react';
import type { ID } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import type { SelectOption } from '@/design-system/primitives';
import { selectableModels } from '../lib/models';
import { useProviders } from '../store';

/** Combobox options for every usable model, plus the current one if it has since been turned off. */
export function useModelOptions(current?: ID): SelectOption[] {
  const providers = useProviders((state) => state.providers);
  const usable = selectableModels(providers);
  const extra = usable.some((model) => model.id === current)
    ? []
    : providers.flatMap((provider) => provider.models).filter((model) => model.id === current);
  return [...usable, ...extra].map((model) => {
    const provider = providers.find((item) => item.id === model.providerId);
    return {
      value: model.id,
      label: model.name,
      description: provider?.name,
      icon: provider
        ? createElement(ProviderIcon, { brand: provider.brand, label: null })
        : undefined,
    };
  });
}
