import { useTranslation } from 'react-i18next';
import { ModelSelect, toast } from '@/design-system/primitives';
import { formatCost } from '@/shared/lib/format';
import { blendedPrice } from '../lib/models';
import { useOneShotProviders } from '../runtimes/roles';
import { setDefault } from '../lib/actions';
import { useProvidersData } from '../lib/data';
import { allModels, type DefaultRole } from '../store';
import { useModelSelectLabels } from '@/shared/models';

export interface DefaultRoleRowProps {
  role: DefaultRole;
}

/** One kind of work: what it is and what it costs on the left, its model on the right. */
export function DefaultRoleRow({ role }: DefaultRoleRowProps) {
  const { t, i18n } = useTranslation('providers');
  const { providers, defaults } = useProvidersData();
  const value = defaults[role];
  const single = role === 'fast' || role === 'title';
  const { choices, local, loading } = useOneShotProviders(providers);
  const options = single ? choices : providers;
  const empty = single && !loading && !options.some((p) => p.models.length > 0);
  const labels = useModelSelectLabels();
  const model = allModels(options).find((item) => item.id === value);
  const price = model ? blendedPrice(model) : null;
  const provider = model ? providers.find((item) => item.id === model.providerId) : undefined;
  // Every conversation's text reaches this provider (L04 §5.8 role consent): said, not buried.
  const consent =
    (role === 'title' || role === 'fast') && provider && provider.auth !== 'local'
      ? t(`role_consent.${role}`, { provider: provider.name })
      : null;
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
        {consent ? <span className="text-xs text-fg-muted">{consent}</span> : null}
      </div>
      <ModelSelect
        providers={options}
        disabled={single && (!local || empty)}
        value={value}
        onValueChange={(modelId) => {
          if (!modelId || modelId === value) return;
          void setDefault(role, modelId).then((saved) => {
            if (saved) toast({ tone: 'success', title: t('toast.defaultSet', { role: title }) });
          });
        }}
        labels={empty ? { ...labels, placeholder: t('runtime.noRole.' + role) } : labels}
        align="end"
        aria-label={t('defaults.modelFor', { role: title })}
        className="w-64"
      />
    </div>
  );
}
