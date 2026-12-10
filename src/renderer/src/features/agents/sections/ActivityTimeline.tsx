import {
  Brain,
  CircleAlert,
  ListChecks,
  MessageSquare,
  Repeat,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AgentActivity } from '@/domain';
import { EmptyState, Timestamp } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';

const icons: Record<AgentActivity['kind'], { icon: LucideIcon; className: string }> = {
  message: { icon: MessageSquare, className: 'text-fg-secondary' },
  task: { icon: ListChecks, className: 'text-success' },
  routine: { icon: Repeat, className: 'text-info' },
  memory: { icon: Brain, className: 'text-ai' },
  error: { icon: CircleAlert, className: 'text-danger' },
  tool: { icon: Wrench, className: 'text-fg-secondary' },
};

export interface ActivityTimelineProps {
  activity: AgentActivity[];
}

export function ActivityTimeline({ activity }: ActivityTimelineProps) {
  const { t } = useTranslation('agents');
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{t('overview.recent')}</h3>
      {activity.length === 0 ? (
        <EmptyState
          size="sm"
          className="rounded-lg border border-dashed border-line"
          title={t('overview.noActivity')}
        />
      ) : (
        <ol className="relative flex flex-col">
          {activity.map((item, index) => {
            const { icon: Icon, className } = icons[item.kind];
            return (
              <li key={item.id} className="relative flex gap-3 pb-4 last:pb-0">
                {index < activity.length - 1 ? (
                  <span aria-hidden className="absolute top-7 bottom-0 left-3.5 w-px bg-line" />
                ) : null}
                <span className="relative flex size-7 shrink-0 items-center justify-center rounded-full border border-line bg-surface">
                  <Icon strokeWidth={1.75} className={cn('size-3.5', className)} />
                </span>
                <div className="flex min-w-0 flex-1 items-baseline gap-3 pt-1">
                  <span className="min-w-0 flex-1 text-sm">{item.summary}</span>
                  <Timestamp date={item.at} className="shrink-0 text-xs" />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
