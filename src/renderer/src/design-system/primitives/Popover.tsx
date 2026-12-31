import { Popover as RPopover } from 'radix-ui';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { floatingMotion, floatingSurface } from './floating';

export interface PopoverProps {
  /** The element that toggles the popover (rendered with `asChild`). */
  trigger: ReactElement;
  children: ReactNode;
  /** Accessible name of the panel. */
  label?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Trap focus and block outside interaction while open. */
  modal?: boolean;
  /** Classes for the floating surface. */
  className?: string;
  /** Alias of `className`, for call sites that also style a wrapper. */
  contentClassName?: string;
  /** Prevent focusing the first element on open (e.g. for passive info). */
  preventAutoFocus?: boolean;
}

/** Floating panel anchored to a trigger, for small forms and pickers. */
export function Popover({
  trigger,
  children,
  label,
  side = 'bottom',
  align = 'center',
  sideOffset = 6,
  open,
  defaultOpen,
  onOpenChange,
  modal,
  className,
  contentClassName,
  preventAutoFocus,
}: PopoverProps) {
  return (
    <RPopover.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange} modal={modal}>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          aria-label={label}
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={8}
          onOpenAutoFocus={preventAutoFocus ? (event) => event.preventDefault() : undefined}
          className={cn(
            floatingSurface,
            floatingMotion,
            'origin-(--radix-popover-content-transform-origin) p-3 text-sm',
            className,
            contentClassName,
          )}
        >
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

/** Wrap a button inside a popover to close it on click. */
export const PopoverClose = RPopover.Close;
