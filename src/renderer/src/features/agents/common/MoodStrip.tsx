import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentMood, MascotSpec } from '@/domain';
import { Mascot } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { moods } from '../lib/moods';

export interface MoodStripProps {
  spec: MascotSpec;
  value: AgentMood;
  onChange: (mood: AgentMood) => void;
  /** 8 in one row (wide) or 4 per row (narrow). */
  columns?: 4 | 8;
  className?: string;
}

/**
 * A row of small mascots, one per mood, to preview how the agent looks in each state.
 * Preview only: the real mood follows what the agent is doing, so nothing here is saved.
 */
export function MoodStrip({ spec, value, onChange, columns = 8, className }: MoodStripProps) {
  const { t } = useTranslation('agents');
  const hintId = useId();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div
        role="radiogroup"
        aria-label={t('identity.moodPreview')}
        aria-describedby={hintId}
        className={cn('grid gap-1', columns === 8 ? 'grid-cols-8' : 'grid-cols-4')}
      >
        {moods.map((mood) => (
          <button
            key={mood}
            type="button"
            role="radio"
            aria-checked={value === mood}
            onClick={() => onChange(mood)}
            className={cn(
              'flex min-w-0 flex-col items-center gap-1 rounded-lg border px-0.5 pt-2 pb-1.5 outline-none',
              'transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-ring',
              value === mood
                ? 'border-line-strong bg-selected text-fg'
                : 'border-transparent text-fg-muted hover:bg-hover hover:text-fg-secondary',
            )}
          >
            <Mascot spec={spec} mood={mood} size="md" animated={value === mood} />
            <span className="w-full text-center text-2xs leading-tight text-balance">
              {t(`common:mood.${mood}`)}
            </span>
          </button>
        ))}
      </div>
      <p id={hintId} className="px-1 text-center text-2xs text-fg-muted">
        {t('identity.moodPreviewHint')}
      </p>
    </div>
  );
}
