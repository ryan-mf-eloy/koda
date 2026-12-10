import type { HTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/shared/lib/cn';

export type BlockCardTone = 'neutral' | 'warning' | 'danger' | 'success';

export interface BlockCardProps extends HTMLAttributes<HTMLDivElement> {
  /** `warning` adds the amber left accent of pending requests; `danger` tints the whole card. */
  tone?: BlockCardTone;
  /** Narrow cards (links, files, entities) stop at a readable width. */
  narrow?: boolean;
  ref?: Ref<HTMLDivElement>;
}

/** The one frame every rich block shares: surface, hairline border, large radius. */
export function BlockCard({ tone = 'neutral', narrow, className, ...props }: BlockCardProps) {
  return (
    <div
      className={cn(
        'relative w-full min-w-0 overflow-hidden rounded-lg border',
        narrow ? 'max-w-xl' : 'max-w-full',
        tone === 'danger' ? 'border-danger-line bg-danger-soft' : 'border-line bg-surface',
        tone === 'success' && 'border-success-line',
        tone === 'warning' &&
          'before:absolute before:inset-y-0 before:left-0 before:w-0.75 before:bg-warning',
        className,
      )}
      {...props}
    />
  );
}

export interface BlockCardHeaderProps {
  icon?: ReactNode;
  title: ReactNode;
  /** Quiet text after the title (language, counts). */
  meta?: ReactNode;
  /** Right-aligned controls. */
  actions?: ReactNode;
  className?: string;
}

/** Thin header row used by code, diff, chart and plan cards. */
export function BlockCardHeader({ icon, title, meta, actions, className }: BlockCardHeaderProps) {
  return (
    <div
      className={cn(
        'flex h-9 min-w-0 items-center gap-2 border-b border-line pr-1.5 pl-3 text-xs',
        className,
      )}
    >
      {icon ? <span className="flex shrink-0 text-fg-muted [&_svg]:size-3.5">{icon}</span> : null}
      <span className="min-w-0 truncate font-medium text-fg-secondary">{title}</span>
      {meta ? <span className="shrink-0 text-fg-muted tabular">{meta}</span> : null}
      <span className="ml-auto flex shrink-0 items-center gap-0.5">{actions}</span>
    </div>
  );
}
