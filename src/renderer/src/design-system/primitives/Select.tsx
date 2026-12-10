import { Check, ChevronDown } from 'lucide-react';
import { Select as RadixSelect } from 'radix-ui';
import type { ReactNode, Ref } from 'react';
import { cn } from '@/shared/lib/cn';
import { useField } from './Field';
import { controlFrame, controlSize, type ControlSize } from './Input';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string> {
  value?: V;
  defaultValue?: V;
  onValueChange?: (value: V) => void;
  options: SelectOption<V>[];
  placeholder?: string;
  size?: ControlSize;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
  className?: string;
  /** Classes for the floating list. */
  contentClassName?: string;
  ref?: Ref<HTMLButtonElement>;
}

/** Native-feeling dropdown for picking one value from a short list. */
export function Select<V extends string = string>({
  value,
  defaultValue,
  onValueChange,
  options,
  placeholder,
  size = 'md',
  invalid,
  disabled,
  id,
  name,
  'aria-label': ariaLabel,
  className,
  contentClassName,
  ref,
}: SelectProps<V>) {
  const field = useField();
  const isInvalid = invalid ?? field?.invalid ?? false;

  return (
    <RadixSelect.Root
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => onValueChange?.(next as V)}
      disabled={disabled}
      name={name}
    >
      <RadixSelect.Trigger
        ref={ref}
        id={id ?? field?.id}
        aria-label={ariaLabel}
        aria-invalid={isInvalid || undefined}
        aria-describedby={field?.describedBy}
        className={cn(
          controlFrame({ invalid: isInvalid, focus: 'self' }),
          controlSize[size],
          'group flex items-center justify-between text-left disabled:pointer-events-none disabled:opacity-50',
          'data-[placeholder]:text-fg-faint [&_svg]:shrink-0',
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2 truncate [&_svg]:text-fg-muted">
          <RadixSelect.Value placeholder={placeholder} />
        </span>
        <RadixSelect.Icon asChild>
          <ChevronDown
            strokeWidth={1.75}
            className="size-3.5 text-fg-muted transition-transform duration-(--duration-fast) group-data-[state=open]:rotate-180"
          />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={4}
          className={cn(
            'z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) animate-scale-in overflow-hidden rounded-lg bg-overlay text-fg shadow-md',
            contentClassName,
          )}
        >
          <RadixSelect.Viewport className="p-1">
            {options.map((option) => (
              <RadixSelect.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className={cn(
                  // Same height, text size and icon column as the trigger, so the list reads as its continuation.
                  'relative flex min-h-control-md cursor-default gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm text-fg outline-none select-none',
                  'data-[disabled]:opacity-50 data-[highlighted]:bg-hover data-[state=checked]:font-medium',
                  option.description ? 'items-start' : 'items-center',
                )}
              >
                <span className="flex min-w-0 flex-col">
                  <RadixSelect.ItemText>
                    <span className="flex items-center gap-2 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-muted">
                      {option.icon}
                      {option.label}
                    </span>
                  </RadixSelect.ItemText>
                  {option.description ? (
                    <span
                      className={cn('text-xs font-normal text-fg-muted', option.icon && 'pl-6')}
                    >
                      {option.description}
                    </span>
                  ) : null}
                </span>
                <RadixSelect.ItemIndicator
                  className={cn(
                    'absolute right-2 flex h-5 items-center text-fg-secondary',
                    option.description ? 'top-1.5' : 'top-1/2 -translate-y-1/2',
                  )}
                >
                  <Check strokeWidth={2} className="size-3.5" />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
