import { Check } from 'lucide-react';
import { motion } from 'motion/react';
import { Mascot } from '@/design-system/mascots';
import type { StarterAgent } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { useStarterText } from '../lib/use-starter-text';

export interface StarterCardProps {
  starter: StarterAgent;
  selected: boolean;
  onToggle: () => void;
}

/** A suggested teammate; its mascot hops whenever it is toggled. */
export function StarterCard({ starter, selected, onToggle }: StarterCardProps) {
  const reduced = useReducedMotion();
  const text = useStarterText();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      onClick={onToggle}
      className={cn(
        'relative flex min-w-0 flex-col items-center gap-2 rounded-lg border px-2 pt-4 pb-3 text-center transition-[border-color,background-color] duration-120 outline-none focus-visible:ring-2 focus-visible:ring-line-strong',
        selected ? 'border-fg/50 bg-raised' : 'border-line bg-surface hover:bg-hover',
      )}
    >
      <motion.span
        className="flex shrink-0"
        animate={
          reduced
            ? undefined
            : selected
              ? { y: [0, -9, 0, -2, 0], scale: [1, 1.06, 0.97, 1.01, 1] }
              : { y: [0, -4, 0], scale: [1, 0.96, 1] }
        }
        transition={{ duration: 0.42, ease: 'easeOut' }}
      >
        <Mascot
          spec={starter.mascot}
          mood={selected ? 'idle' : 'sleeping'}
          size={64}
          extras={false}
          className={cn('transition-opacity duration-180', !selected && 'opacity-60')}
        />
      </motion.span>
      <span className="flex w-full min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-fg">{text.name(starter)}</span>
        <span className="truncate text-xs text-fg-muted">{text.role(starter)}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          'absolute top-2 right-2 flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors duration-120',
          selected ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong',
        )}
      >
        {selected ? <Check strokeWidth={2.5} className="size-3" /> : null}
      </span>
    </button>
  );
}
