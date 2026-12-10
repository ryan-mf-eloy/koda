import { cva } from 'class-variance-authority';
import type { HTMLAttributes, Ref } from 'react';
import { cn } from '@/shared/lib/cn';

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'ai';

const badgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1 rounded-sm border font-medium whitespace-nowrap tabular [&_svg]:size-3 [&_svg]:shrink-0',
  {
    variants: {
      tone: {
        neutral: 'border-line bg-hover text-fg-secondary',
        success: 'border-success-line bg-success-soft text-success',
        warning: 'border-warning-line bg-warning-soft text-warning',
        danger: 'border-danger-line bg-danger-soft text-danger',
        info: 'border-info-line bg-info-soft text-info',
        ai: 'border-ai-line bg-ai-soft text-ai',
      },
      size: {
        sm: 'h-4.5 px-1.5 text-2xs',
        md: 'h-5 px-1.5 text-xs',
      },
    },
    defaultVariants: { tone: 'neutral', size: 'md' },
  },
);

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  size?: 'sm' | 'md';
  /** Leading status dot in the tone color. */
  dot?: boolean;
  ref?: Ref<HTMLSpanElement>;
}

/** Small tinted label for status and counts. */
export function Badge({ tone, size, dot = false, className, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone, size }), className)} {...props}>
      {dot ? <span aria-hidden className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}
