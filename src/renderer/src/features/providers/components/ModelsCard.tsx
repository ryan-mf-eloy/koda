import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import {
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  toast,
} from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { enabledCount } from '../lib/models';
import { ModelsTable } from './ModelsTable';

export interface ModelsCardProps {
  provider: Provider;
}

const REFRESH_MS = 800;

/** The provider's models with on/off switches. */
export function ModelsCard({ provider }: ModelsCardProps) {
  const { t } = useTranslation('providers');
  const [refreshing, setRefreshing] = useState(false);
  const usable = provider.status === 'connected';

  const refresh = () => {
    setRefreshing(true);
    window.setTimeout(() => {
      setRefreshing(false);
      toast({ title: t('toast.modelsUpToDate', { name: provider.name }) });
    }, REFRESH_MS);
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-0.5">
          <CardTitle>{t('models.title')}</CardTitle>
          <CardDescription>
            {t('models.enabledOf', {
              enabled: enabledCount(provider),
              total: provider.models.length,
            })}
          </CardDescription>
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={!usable || refreshing}
          onClick={refresh}
          icon={<RefreshCw strokeWidth={1.75} className={cn(refreshing && 'animate-spin')} />}
        >
          {t('models.refresh')}
        </Button>
      </CardHeader>
      <div className="@container overflow-x-auto border-t border-line">
        <ModelsTable models={provider.models} disabled={!usable} compact />
      </div>
    </Card>
  );
}
