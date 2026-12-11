import type { ReasoningEffort } from '@/domain';
import { cn } from '@/shared/lib/cn';

export interface EffortPillProps {
  effort: ReasoningEffort;
  /** Translated level name; rendered uppercase. */
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}

const tone: Record<ReasoningEffort, string> = {
  none: 'bg-active text-fg-muted',
  minimal: 'bg-active text-fg-muted',
  low: 'bg-active text-fg-muted',
  medium: 'bg-selected text-fg-secondary',
  high: 'bg-success-soft text-success ring-1 ring-success-line ring-inset',
  xhigh: 'bg-success-soft text-success ring-1 ring-success-line ring-inset',
  // Gradient stays within the solid range so white text keeps 4.5:1; the sheen is a soft top light.
  max: [
    'relative overflow-hidden bg-success-solid text-on-solid shadow-sm',
    'bg-[linear-gradient(100deg,var(--success-solid),color-mix(in_oklab,var(--success-solid)_78%,var(--success)))]',
    'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-1/2',
    'before:bg-[linear-gradient(to_bottom,color-mix(in_oklab,var(--on-solid)_22%,transparent),transparent)]',
  ].join(' '),
};

/** Uppercase effort label whose weight grows with the level. */
export function EffortPill({ effort, label, size = 'sm', className }: EffortPillProps) {
  return (
    <span
      data-effort={effort}
      className={cn(
        'inline-flex shrink-0 items-center rounded-full font-semibold tracking-wider uppercase',
        size === 'sm' ? 'h-4.5 px-1.5 text-3xs' : 'h-5.5 px-2 text-2xs',
        tone[effort],
        className,
      )}
    >
      {label}
    </span>
  );
}
