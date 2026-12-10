import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Mascot } from '@/design-system/mascots';
import { Button, Card, EmptyState, Skeleton } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { ProviderLimitCard } from './ProviderLimitCard';

/** One card per connected provider with its usage windows and an alert rule. */
export function LimitsTab() {
  const { t } = useTranslation('reports');
  const providers = useResource(() => services.providers.list(), []);

  if (providers.status !== 'ready') {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        {[0, 1, 2].map((i) => (
          <Card key={i} className="gap-4 p-4">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </Card>
        ))}
      </div>
    );
  }

  const withLimits = providers.data.filter((p) => p.status === 'connected' && p.usage.length > 0);
  if (withLimits.length === 0) {
    return (
      <EmptyState
        icon={
          <Mascot
            spec={{ seed: 'limits', shape: 'cloud', hue: 'sky', accessory: 'none' }}
            mood="sleeping"
            size="xl"
          />
        }
        title={t('limits.empty')}
        description={t('limits.emptyHint')}
        action={
          <Button asChild variant="primary">
            <Link to="/providers">{t('limits.connect')}</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-fg-muted">{t('limits.intro')}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {withLimits.map((provider) => (
          <ProviderLimitCard key={provider.id} provider={provider} />
        ))}
      </div>
    </div>
  );
}
