import { useId, type ReactNode } from 'react';
import { Popover } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';

export type StatusTone = 'neutral' | 'warning' | 'danger';

export interface StatusItemProps {
  /** Accessible name of the button. Must contain the visible text (WCAG 2.5.3 Label in Name). */
  label: string;
  /** Extra spoken detail, exposed through aria-describedby. */
  description?: string;
  /** Contents of the popover opened above the item. */
  popover?: ReactNode;
  tone?: StatusTone;
  /** Render a static copy for width measurement (no button, no popover). */
  measure?: boolean;
  popoverClassName?: string;
  align?: 'start' | 'center' | 'end';
  className?: string;
  children: ReactNode;
}

const base =
  'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-1.5 text-xs whitespace-nowrap [&_svg]:size-3.5 [&_svg]:shrink-0';

const tones: Record<StatusTone, string> = {
  neutral:
    'text-fg-muted hover:bg-hover hover:text-fg data-[state=open]:bg-hover data-[state=open]:text-fg',
  // Light theme: the amber token is under 4.5:1 on its tint, so text goes neutral and only the
  // icons and meters keep the signal colour.
  warning:
    'bg-warning-soft text-warning light:text-fg-secondary light:[&_svg]:text-warning hover:bg-warning-soft data-[state=open]:ring-1 data-[state=open]:ring-warning-line',
  danger:
    'bg-danger-soft text-danger hover:bg-danger-soft data-[state=open]:ring-1 data-[state=open]:ring-danger-line',
};

/** One status bar entry: a quiet button that opens a popover above it. */
export function StatusItem({
  label,
  description,
  popover,
  tone = 'neutral',
  measure,
  popoverClassName,
  align = 'start',
  className,
  children,
}: StatusItemProps) {
  const descriptionId = useId();
  if (measure) return <span className={cn(base, className)}>{children}</span>;

  const button = (
    <button
      type="button"
      aria-label={label}
      aria-describedby={description ? descriptionId : undefined}
      className={cn(
        base,
        'transition-[background-color,color,box-shadow] duration-(--duration-fast) ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring',
        tones[tone],
        className,
      )}
    >
      {children}
      {description ? (
        <span id={descriptionId} hidden>
          {description}
        </span>
      ) : null}
    </button>
  );

  if (!popover) return button;
  return (
    <Popover
      trigger={button}
      side="top"
      align={align}
      sideOffset={6}
      className={cn('w-80 p-0', popoverClassName)}
    >
      {popover}
    </Popover>
  );
}
