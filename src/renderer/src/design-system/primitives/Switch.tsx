import { Switch as RadixSwitch } from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export interface SwitchProps extends Omit<ComponentProps<typeof RadixSwitch.Root>, 'children'> {
  size?: 'sm' | 'md';
  /** Optional inline label to the right. */
  label?: ReactNode;
}

/** On/off toggle for settings that apply immediately. */
export function Switch({ size = 'md', label, className, id, ...props }: SwitchProps) {
  const generated = useId();
  const switchId = id ?? generated;
  const control = (
    <RadixSwitch.Root
      id={switchId}
      className={cn(
        'group inline-flex shrink-0 items-center rounded-full border border-transparent p-px',
        'bg-line-strong transition-colors duration-(--duration-base) ease-out',
        'hover:bg-ring/60 data-[state=checked]:bg-accent data-[state=checked]:hover:bg-accent-hover',
        'disabled:pointer-events-none disabled:opacity-50',
        size === 'sm' ? 'h-4 w-7' : 'h-5 w-9',
        className,
      )}
      {...props}
    >
      <RadixSwitch.Thumb
        className={cn(
          'block rounded-full bg-fg shadow-sm transition-transform duration-(--duration-base) ease-out',
          'data-[state=checked]:bg-accent-fg light:bg-surface',
          size === 'sm'
            ? 'size-3 data-[state=checked]:translate-x-3'
            : 'size-4 data-[state=checked]:translate-x-4',
        )}
      />
    </RadixSwitch.Root>
  );
  if (!label) return control;
  return (
    <div className="inline-flex items-center gap-2">
      {control}
      <label htmlFor={switchId} className="text-sm text-fg-secondary">
        {label}
      </label>
    </div>
  );
}
