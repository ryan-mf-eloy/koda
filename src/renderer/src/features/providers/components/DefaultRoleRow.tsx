import { useTranslation } from 'react-i18next';
import { ModelSelect, toast } from '@/design-system/primitives';
import { formatCost } from '@/shared/lib/format';
import { blendedPrice } from '../lib/models';
import { allModels, useProviders, type DefaultRole } from '../store';
import { useModelSelectLabels } from '@/shared/models';

export interface DefaultRoleRowProps {
  role: DefaultRole;
}

/** One kind of work: what it is and what it costs on the left, its model on the right. */
export function DefaultRoleRow({ role }: DefaultRoleRowProps) {
  const { t, i18n } = useTranslation('providers');
  const providers = useProviders((state) => state.providers);
  const value = useProviders((state) => state.defaults[role]);
  const setDefault = useProviders((state) => state.setDefault);
  const labels = useModelSelectLabels();
  const model = allModels(providers).find((item) => item.id === value);
  const price = model ? blendedPrice(model) : 0;
  const title = t(`defaults.roles.${role}.title`);

  return (
    <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-sm text-fg-secondary">{t(`defaults.roles.${role}.hint`)}</span>
        <span className="text-xs text-fg-muted tabular">
          {price === null
            ? t('price_unknown')
            : price > 0
              ? t('defaults.estimate', { price: formatCost(price, i18n.language) })
              : t('defaults.estimateFree')}
        </span>
      </div>
      <ModelSelect
        providers={providers}
        value={value}
        onValueChange={(modelId) => {
          if (!modelId || modelId === value) return;
          setDefault(role, modelId);
          toast({ tone: 'success', title: t('toast.defaultSet', { role: title }) });
        }}
        labels={labels}
        align="end"
        aria-label={t('defaults.modelFor', { role: title })}
        className="w-64"
      />
    </div>
  );
}
