import { motion } from 'motion/react';
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { spring } from '@/design-system/tokens';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';

export interface SegmentedOption<V extends string = string> {
  value: V;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<V extends string = string> {
  value: V;
  onValueChange: (value: V) => void;
  options: SegmentedOption<V>[];
  size?: 'sm' | 'md';
  /** Stretch segments to fill the width. */
  fullWidth?: boolean;
  'aria-label'?: string;
  className?: string;
}

/** A row of mutually exclusive options with a sliding thumb. */
export function SegmentedControl<V extends string = string>({
  value,
  onValueChange,
  options,
  size = 'md',
  fullWidth = false,
  'aria-label': ariaLabel,
  className,
}: SegmentedControlProps<V>) {
  const layoutId = useId();
  const reduced = useReducedMotion();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const move = (from: number, step: number) => {
    const enabled = options.filter((option) => !option.disabled);
    if (enabled.length === 0) return;
    const current = enabled.findIndex((option) => option.value === options[from]?.value);
    const next = enabled[(current + step + enabled.length) % enabled.length];
    if (!next) return;
    onValueChange(next.value);
    buttons.current[options.indexOf(next)]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') move(index, 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') move(index, -1);
    else return;
    event.preventDefault();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md bg-hover p-0.5',
        size === 'sm' ? 'h-control-sm' : 'h-control-md',
        fullWidth && 'flex w-full',
        className,
      )}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onValueChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              'relative flex h-full items-center justify-center gap-1.5 rounded-sm font-medium whitespace-nowrap select-none',
              'transition-colors duration-(--duration-fast) ease-out disabled:opacity-50',
              "[&_svg:not([class*='size-'])]:size-3.5",
              size === 'sm' ? 'px-2 text-xs' : 'px-2.5 text-sm',
              fullWidth && 'flex-1',
              selected ? 'text-fg' : 'text-fg-muted hover:text-fg-secondary',
            )}
          >
            {selected ? (
              <motion.span
                layoutId={layoutId}
                transition={reduced ? { duration: 0 } : spring.snappy}
                className="absolute inset-0 rounded-sm bg-raised shadow-sm ring-1 ring-line light:bg-surface"
              />
            ) : null}
            <span className="relative flex items-center gap-1.5">
              {option.icon}
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
