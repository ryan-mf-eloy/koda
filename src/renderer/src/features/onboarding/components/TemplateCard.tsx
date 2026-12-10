import { Check } from 'lucide-react';
import { motion } from 'motion/react';
import { Mascot } from '@/design-system/mascots';
import type { AgentTemplate } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { useTemplateText } from '../lib/use-template-text';

export interface TemplateCardProps {
  template: AgentTemplate;
  selected: boolean;
  onToggle: () => void;
}

/** A teammate template; its mascot hops whenever it is toggled. */
export function TemplateCard({ template, selected, onToggle }: TemplateCardProps) {
  const reduced = useReducedMotion();
  const text = useTemplateText();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      onClick={onToggle}
      className={cn(
        'flex items-center gap-3 rounded-lg border p-2.5 pr-3 text-left transition-[border-color,background-color] duration-120 outline-none focus-visible:ring-2 focus-visible:ring-line-strong',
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
          spec={template.mascot}
          mood={selected ? 'idle' : 'sleeping'}
          size="lg"
          extras={false}
          className={cn('transition-opacity duration-180', !selected && 'opacity-60')}
        />
      </motion.span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-fg">{text.name(template)}</span>
        <span className="truncate text-xs text-fg-muted">{text.role(template)}</span>
      </span>
      <span
        aria-hidden
        className={cn(
          'flex size-4.5 shrink-0 items-center justify-center rounded-full border transition-colors duration-120',
          selected ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong',
        )}
      >
        {selected ? <Check strokeWidth={2.5} className="size-3" /> : null}
      </span>
    </button>
  );
}
