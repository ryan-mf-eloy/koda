import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { Badge, StatusDot } from '@/design-system/primitives';

const tone = { connected: 'success', error: 'danger', disconnected: 'neutral' } as const;

export interface ProviderStatusProps {
  provider: Pick<Provider, 'status' | 'auth'>;
  variant?: 'dot' | 'badge';
  className?: string;
}

/** Connected (green) · error (red) · not connected (grey); local providers read "Local". */
export function ProviderStatus({ provider, variant = 'badge', className }: ProviderStatusProps) {
  const { t } = useTranslation('providers');
  const label =
    provider.status === 'connected' && provider.auth === 'local'
      ? t('status.local')
      : t(`status.${provider.status}`);
  if (variant === 'dot')
    return <StatusDot tone={tone[provider.status]} label={label} className={className} />;
  return (
    <Badge tone={tone[provider.status]} dot size="sm" className={className}>
      {label}
    </Badge>
  );
}
