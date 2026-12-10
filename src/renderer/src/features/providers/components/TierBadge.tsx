import { useTranslation } from 'react-i18next';
import type { Model } from '@/domain';
import { Badge } from '@/design-system/primitives';

const tone = { flagship: 'ai', balanced: 'info', fast: 'neutral', local: 'success' } as const;

export interface TierBadgeProps {
  tier: Model['tier'];
}

/** Flagship / Balanced / Fast / Local. */
export function TierBadge({ tier }: TierBadgeProps) {
  const { t } = useTranslation('providers');
  return (
    <Badge tone={tone[tier]} size="sm">
      {t(`tier.${tier}`)}
    </Badge>
  );
}
