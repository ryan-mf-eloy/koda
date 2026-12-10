import { useTranslation } from 'react-i18next';
import type { Integration } from '@/domain';
import { Badge } from '@/design-system/primitives';

export interface IntegrationStatusBadgeProps {
  status: Integration['status'];
  size?: 'sm' | 'md';
}

/** Connected (green) / Needs attention (amber) / Not connected (neutral). */
export function IntegrationStatusBadge({ status, size = 'md' }: IntegrationStatusBadgeProps) {
  const { t } = useTranslation('integrations');
  if (status === 'connected')
    return (
      <Badge tone="success" dot size={size}>
        {t('status.connected')}
      </Badge>
    );
  if (status === 'needs-attention')
    return (
      <Badge tone="warning" dot size={size}>
        {t('status.needsAttention')}
      </Badge>
    );
  return (
    <Badge size={size} dot>
      {t('status.available')}
    </Badge>
  );
}
