import type { LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Card, Combobox, toast } from '@/design-system/primitives';
import { formatCost } from '@/shared/lib/format';
import { blendedPrice } from '../lib/models';
import { allModels, useProviders, type DefaultRole } from '../store';
import { useModelOptions } from './useModelOptions';

export interface DefaultRoleCardProps {
  kind: DefaultRole;
  icon: LucideIcon;
}

/** One kind of work, its model and what it costs. */
export function DefaultRoleCard({ kind: role, icon: Icon }: DefaultRoleCardProps) {
  const { t, i18n } = useTranslation('providers');
  const providers = useProviders((state) => state.providers);
  const value = useProviders((state) => state.defaults[role]);
  const setDefault = useProviders((state) => state.setDefault);
  const options = useModelOptions(value);
  const model = allModels(providers).find((item) => item.id === value);
  const price = model ? blendedPrice(model) : 0;
  const title = t(`defaults.roles.${role}.title`);

  return (
    <Card className="gap-3 p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-line bg-raised text-fg-secondary">
          <Icon strokeWidth={1.75} className="size-4" />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-sm font-medium">{title}</h3>
          <p className="text-xs text-fg-muted">{t(`defaults.roles.${role}.hint`)}</p>
        </div>
      </div>
      <Combobox
        value={value}
        onValueChange={(modelId) => {
          setDefault(role, modelId);
          toast({ tone: 'success', title: t('toast.defaultSet', { role: title }) });
        }}
        options={options}
        aria-label={t('defaults.modelFor', { role: title })}
        searchPlaceholder={t('defaults.searchModels')}
        emptyText={t('models.noMatch')}
      />
      <p className="text-xs text-fg-muted tabular">
        {price > 0
          ? t('defaults.estimate', { price: formatCost(price, i18n.language) })
          : t('defaults.estimateFree')}
      </p>
    </Card>
  );
}
