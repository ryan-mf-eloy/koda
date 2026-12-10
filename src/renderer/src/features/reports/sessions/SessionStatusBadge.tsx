import { useTranslation } from 'react-i18next';
import type { SessionUsageRow } from '@/domain';
import { Badge, type BadgeTone } from '@/design-system/primitives';

export interface SessionStatusBadgeProps {
  status: SessionUsageRow['status'];
}

const tone: Record<SessionUsageRow['status'], BadgeTone> = {
  running: 'warning',
  completed: 'success',
  failed: 'danger',
};

export function SessionStatusBadge({ status }: SessionStatusBadgeProps) {
  const { t } = useTranslation('reports');
  return (
    <Badge tone={tone[status]} dot size="sm">
      {t(`sessions.status.${status}`)}
    </Badge>
  );
}
