import { ChevronsUpDown } from 'lucide-react';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { controlFrame, controlSize } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';

export interface PropertyButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
}

/** Field-like trigger for the state and label pickers; same frame as Select and Combobox. */
export function PropertyButton({ className, children, ref, ...props }: PropertyButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      {...props}
      className={cn(
        controlFrame({ focus: 'self' }),
        controlSize.md,
        'flex items-center justify-between text-left',
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2 truncate">{children}</span>
      <ChevronsUpDown strokeWidth={1.75} className="size-3.5 shrink-0 text-fg-muted" aria-hidden />
    </button>
  );
}
