import { cva } from 'class-variance-authority';
import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/shared/lib/cn';
import { useField } from './Field';

/** Shared frame for text-like controls (Input, Textarea, Select and Combobox triggers). */
export const controlFrame = cva(
  [
    'w-full rounded-lg border border-line-strong bg-surface text-fg',
    'transition-[border-color,box-shadow] duration-(--duration-fast) ease-out',
    'hover:border-ring/60',
    'has-[:disabled]:pointer-events-none has-[:disabled]:opacity-50',
  ],
  {
    variants: {
      invalid: {
        true: 'border-danger-line hover:border-danger-line',
        false: '',
      },
      focus: {
        within: 'focus-within:border-ring focus-within:ring-3 focus-within:ring-hover',
        self: 'outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-hover data-[state=open]:border-ring',
      },
    },
    compoundVariants: [
      {
        invalid: true,
        focus: 'within',
        className: 'focus-within:border-danger focus-within:ring-danger-soft',
      },
      {
        invalid: true,
        focus: 'self',
        className: 'focus-visible:border-danger focus-visible:ring-danger-soft',
      },
    ],
    defaultVariants: { invalid: false, focus: 'within' },
  },
);

export const controlSize = {
  sm: 'h-control-sm gap-1.5 px-2 text-xs rounded-md',
  md: 'h-control-md gap-2 px-2.5 text-sm',
  lg: 'h-control-lg gap-2 px-3 text-sm',
} as const;

export type ControlSize = keyof typeof controlSize;

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: ControlSize;
  /** Icon or text before the value. */
  leading?: ReactNode;
  /** Icon, unit or action after the value. */
  trailing?: ReactNode;
  invalid?: boolean;
  /** Classes for the outer frame; `className` goes to the `<input>`. */
  containerClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

/** Single-line text input with optional leading and trailing slots. */
export function Input({
  size = 'md',
  leading,
  trailing,
  invalid,
  containerClassName,
  className,
  id,
  'aria-describedby': describedBy,
  ...props
}: InputProps) {
  const field = useField();
  const isInvalid = invalid ?? field?.invalid ?? false;

  return (
    <div
      className={cn(
        controlFrame({ invalid: isInvalid }),
        'flex items-center',
        controlSize[size],
        containerClassName,
      )}
    >
      {leading ? (
        <span className="flex shrink-0 items-center text-fg-muted [&_svg]:size-4">{leading}</span>
      ) : null}
      <input
        id={id ?? field?.id}
        aria-invalid={isInvalid || undefined}
        aria-describedby={describedBy ?? field?.describedBy}
        className={cn(
          'h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg-faint',
          className,
        )}
        {...props}
      />
      {trailing ? (
        <span className="flex shrink-0 items-center gap-1 text-fg-muted [&_svg]:size-4">
          {trailing}
        </span>
      ) : null}
    </div>
  );
}
