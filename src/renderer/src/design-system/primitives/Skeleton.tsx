import type { HTMLAttributes } from 'react';
import { cn } from '@/shared/lib/cn';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
  /** Render a paragraph of N text lines (last one shorter) instead of one block. */
  lines?: number;
}

const block =
  'animate-shimmer rounded-md bg-[linear-gradient(90deg,var(--bg-active)_25%,var(--line-strong)_50%,var(--bg-active)_75%)] bg-[length:200%_100%]';

/** Shimmering placeholder. Size it with `className` to match the final layout. */
export function Skeleton({ lines, className, ...props }: SkeletonProps) {
  if (lines !== undefined) {
    return (
      <div aria-hidden className={cn('flex flex-col gap-2', className)} {...props}>
        {Array.from({ length: lines }, (_, index) => (
          <div
            key={index}
            className={cn(
              block,
              'h-3 rounded-sm',
              index === lines - 1 && lines > 1 ? 'w-3/5' : 'w-full',
            )}
          />
        ))}
      </div>
    );
  }
  return <div aria-hidden className={cn(block, 'h-4', className)} {...props} />;
}
