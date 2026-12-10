import { cva } from 'class-variance-authority';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/shared/lib/cn';

const iconButtonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center select-none',
    'transition-[background-color,color,border-color,transform,opacity] duration-(--duration-fast) ease-out',
    'active:scale-[0.94] disabled:pointer-events-none disabled:opacity-50',
    '[&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        ghost: 'text-fg-muted hover:bg-hover hover:text-fg',
        secondary: 'border border-line bg-hover text-fg-secondary hover:bg-active hover:text-fg',
        outline: 'border border-line-strong text-fg-secondary hover:bg-hover hover:text-fg',
        primary: 'bg-accent text-accent-fg shadow-sm hover:bg-accent-hover',
      },
      size: {
        sm: "size-control-sm rounded-sm [&_svg:not([class*='size-'])]:size-3.5",
        md: "size-control-md rounded-md [&_svg:not([class*='size-'])]:size-4",
        lg: "size-control-lg rounded-md [&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: { variant: 'ghost', size: 'md' },
  },
);

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Required accessible name; also used as the native title. */
  label: string;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'ghost' | 'secondary' | 'outline' | 'primary';
  /** Pressed / selected look. */
  active?: boolean;
  /** The icon. */
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** Square icon-only button. Wrap with `Tooltip` for a richer hint. */
export function IconButton({
  label,
  size,
  variant,
  active = false,
  className,
  children,
  type = 'button',
  title,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      data-active={active || undefined}
      className={cn(
        iconButtonVariants({ variant, size }),
        active && variant !== 'primary' && 'bg-active text-fg',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
