import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Integration } from '@/domain';
import { Button } from '@/design-system/primitives';
import { rowAction } from '../lib/accounts';
import { useCatalogText } from '../lib/use-catalog-text';
import { pillAction } from '../lib/pill';
import { useIntegrations } from '../store';
import { BrandTile } from './BrandTile';
import { CatalogRow } from './CatalogRow';

export interface IntegrationRowProps {
  integration: Integration;
}

/** Catalog row: Connect, Reconnect, or a quiet "✓ Connected" / "✓ 2 accounts". */
export function IntegrationRow({ integration }: IntegrationRowProps) {
  const { t } = useTranslation('integrations');
  const text = useCatalogText();
  const openDrawer = useIntegrations((state) => state.openDrawer);
  const openConnect = useIntegrations((state) => state.openConnect);
  const action = rowAction(integration);
  const broken = integration.accounts.find((account) => account.status !== 'connected');

  return (
    <CatalogRow
      tile={<BrandTile brand={integration.brand} size="lg" />}
      name={integration.name}
      description={
        broken ? t('row.expired', { account: broken.handle }) : text.description(integration)
      }
      tone={broken ? 'warning' : undefined}
      onOpen={() =>
        action.kind === 'connect' ? openConnect(integration.id) : openDrawer(integration.id)
      }
      action={
        action.kind === 'connect' ? (
          <Button
            size="sm"
            variant="secondary"
            className={pillAction}
            onClick={() => openConnect(integration.id, { kind: 'new' })}
            aria-label={t('row.connectLabel', { name: integration.name })}
          >
            {t('common:actions.connect')}
          </Button>
        ) : action.kind === 'reconnect' ? (
          <Button
            size="sm"
            variant="secondary"
            className={pillAction}
            onClick={() =>
              openConnect(integration.id, { kind: 'reconnect', accountId: action.accountId })
            }
            aria-label={t('row.reconnectLabel', { name: integration.name })}
          >
            {t('attention.reconnect')}
          </Button>
        ) : (
          <span className="pointer-events-none flex items-center gap-1.5 px-2 text-sm text-fg-muted">
            <Check strokeWidth={2} className="size-3.5" aria-hidden />
            {action.accounts > 1
              ? t('row.accounts', { count: action.accounts })
              : t('status.connected')}
          </span>
        )
      }
    />
  );
}
