import { X } from 'lucide-react';
import type { HTMLAttributes, Ref } from 'react';
import { cn } from '@/shared/lib/cn';

export interface TagProps extends HTMLAttributes<HTMLSpanElement> {
  /** OKLCH hue for a small colored dot (see `hues` in tokens). */
  hue?: number;
  size?: 'sm' | 'md';
  /** Shows a remove button. */
  onRemove?: () => void;
  /** Accessible name of the remove button. */
  removeLabel?: string;
  ref?: Ref<HTMLSpanElement>;
}

/** Quiet neutral label, e.g. a role ("Team lead") or a topic chip. */
export function Tag({
  hue,
  size = 'md',
  onRemove,
  removeLabel = 'Remove',
  className,
  children,
  ...props
}: TagProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full shrink-0 items-center gap-1 rounded-sm bg-hover font-medium whitespace-nowrap text-fg-secondary',
        size === 'sm' ? 'h-4.5 px-1.5 text-2xs' : 'h-5 px-1.5 text-xs',
        onRemove && 'pr-0.5',
        className,
      )}
      {...props}
    >
      {hue !== undefined ? (
        <span
          aria-hidden
          className="size-1.5 shrink-0 rounded-full"
          style={{ background: `oklch(0.72 0.14 ${hue})` }}
        />
      ) : null}
      <span className="truncate">{children}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          className="flex size-4 items-center justify-center rounded-xs text-fg-muted transition-colors duration-(--duration-fast) hover:bg-active hover:text-fg"
        >
          <X strokeWidth={1.75} className="size-3" />
        </button>
      ) : null}
    </span>
  );
}
