import { createElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { ID } from '@/domain';
import { ModelIcon } from '@/design-system/brands';
import type { SelectOption } from '@/design-system/primitives';
import { unavailableReason } from '../lib/status';
import { useProviders } from '../store';

/**
 * Combobox options for every model: usable ones first with their provider underneath, then the
 * rest disabled with the reason (turned off, provider not connected, key rejected). The current
 * value stays selectable so the field never shows an empty choice.
 */
export function useModelOptions(current?: ID): SelectOption[] {
  const { t } = useTranslation('providers');
  const providers = useProviders((state) => state.providers);
  const options = providers.flatMap((provider) =>
    provider.models.map((model) => {
      const reason = unavailableReason(model, provider);
      return {
        value: model.id,
        label: model.name,
        description: reason ? t(`unavailable.${reason}`, { name: provider.name }) : provider.name,
        icon: createElement(ModelIcon, {
          model: model.slug,
          provider: provider.brand,
          label: null,
        }),
        disabled: reason !== null && model.id !== current,
      };
    }),
  );
  return [...options.filter((option) => !option.disabled), ...options.filter((o) => o.disabled)];
}
