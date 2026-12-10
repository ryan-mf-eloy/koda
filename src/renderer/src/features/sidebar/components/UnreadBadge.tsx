import { cn } from '@/shared/lib/cn';

export interface UnreadBadgeProps {
  count: number;
  /** Muted conversations show a quiet grey badge. */
  muted?: boolean;
  /** Spoken label, e.g. "2 unread". */
  label: string;
  className?: string;
}

/** Small pill with an unread count; replaces the timestamp on unread rows. */
export function UnreadBadge({ count, muted, label, className }: UnreadBadgeProps) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn(
        'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-2xs font-semibold tabular',
        muted ? 'bg-active text-fg-muted' : 'bg-accent text-accent-fg',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}
