import { Star } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Model } from '@/domain';
import { DataTable, Switch, Tooltip, type DataTableColumn } from '@/design-system/primitives';
import { formatContext } from '../lib/models';
import { useProviders, type DefaultRole } from '../store';
import { CapabilityGlyphs } from './CapabilityGlyphs';
import { Price } from './Price';
import { TierBadge } from './TierBadge';

export interface ModelsTableProps {
  models: Model[];
  /** Inside a provider: no provider column. */
  compact?: boolean;
  /** Switches off (provider not usable). */
  disabled?: boolean;
  empty?: string;
}

const roles: DefaultRole[] = ['chat', 'coding', 'fast', 'title'];

/**
 * Switch, name, slug, tier, context, price and capabilities for a list of models.
 * `compact` (inside a provider) drops provider and context and folds capabilities under the name.
 */
export function ModelsTable({
  models,
  compact = false,
  disabled = false,
  empty,
}: ModelsTableProps) {
  const { t } = useTranslation('providers');
  const toggleModel = useProviders((state) => state.toggleModel);
  const openModel = useProviders((state) => state.openModel);
  const defaults = useProviders((state) => state.defaults);
  const providers = useProviders((state) => state.providers);
  const providerName = (id: string) => providers.find((provider) => provider.id === id)?.name ?? id;

  const columns: DataTableColumn<Model>[] = [
    {
      id: 'enabled',
      header: <span className="sr-only">{t('models.columns.enabled')}</span>,
      width: 52,
      cell: (model) => (
        <Switch
          size="sm"
          checked={model.enabled}
          disabled={disabled}
          onCheckedChange={() => toggleModel(model.id)}
          aria-label={t('models.toggle', { name: model.name })}
        />
      ),
    },
    {
      id: 'name',
      header: t('models.columns.name'),
      cell: (model) => {
        const defaultFor = roles.filter((role) => defaults[role] === model.id);
        return (
          <span className="flex min-w-0 flex-col py-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => openModel(model.id)}
                className="truncate text-left font-medium hover:underline focus-visible:underline"
              >
                {model.name}
              </button>
              {defaultFor.length ? (
                <Tooltip
                  content={t('models.defaultFor', {
                    roles: defaultFor.map((role) => t(`defaults.roles.${role}.title`)).join(', '),
                  })}
                >
                  <Star
                    strokeWidth={1.75}
                    className="size-3 shrink-0 fill-current text-warning"
                    aria-hidden
                  />
                </Tooltip>
              ) : null}
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="max-w-56 truncate font-mono text-2xs text-fg-muted"
                title={model.slug}
              >
                {model.slug}
              </span>
              {compact ? (
                <CapabilityGlyphs
                  value={model.capabilities}
                  aligned={false}
                  className="-my-0.5 shrink-0 gap-0"
                />
              ) : null}
            </span>
          </span>
        );
      },
    },
    ...(compact
      ? []
      : [
          {
            id: 'provider',
            header: t('models.columns.provider'),
            cell: (model: Model) => (
              <span className="text-fg-secondary">{providerName(model.providerId)}</span>
            ),
          },
        ]),
    {
      id: 'tier',
      header: t('models.columns.tier'),
      cell: (model) => <TierBadge tier={model.tier} />,
    },
    ...(compact
      ? []
      : [
          {
            id: 'context',
            header: t('models.columns.context'),
            numeric: true,
            cell: (model: Model) => formatContext(model.contextWindow),
          },
        ]),
    {
      id: 'price',
      header: t('models.columns.price'),
      numeric: true,
      cell: (model) => <Price model={model} />,
    },
    // Inside a provider the table is narrow: capabilities ride along under the name instead.
    ...(compact
      ? []
      : [
          {
            id: 'capabilities',
            header: t('models.columns.capabilities'),
            cell: (model: Model) => <CapabilityGlyphs value={model.capabilities} />,
          },
        ]),
  ];

  return (
    <DataTable
      columns={columns}
      rows={models}
      getRowId={(model) => model.id}
      empty={empty ?? t('models.empty')}
    />
  );
}
