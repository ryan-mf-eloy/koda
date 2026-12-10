import { Clock, Webhook, Zap } from 'lucide-react';
import type { RoutineTrigger } from '@/domain';
import { cn } from '@/shared/lib/cn';

export interface TriggerIconProps {
  kind: RoutineTrigger['kind'];
  size?: 'sm' | 'md';
  className?: string;
}

const icons = { schedule: Clock, event: Zap, webhook: Webhook } as const;

/** Clock / bolt / webhook in a soft square. */
export function TriggerIcon({ kind, size = 'md', className }: TriggerIconProps) {
  const Icon = icons[kind];
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md bg-hover text-fg-secondary',
        size === 'md' ? 'size-9' : 'size-7',
        className,
      )}
    >
      <Icon strokeWidth={1.75} className={size === 'md' ? 'size-4' : 'size-3.5'} />
    </span>
  );
}
