import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { STEPS } from '../lib/onboarding-reducer';

export interface ProgressDotsProps {
  step: number;
  /** Jump back to a visited step. */
  onGoto: (step: number) => void;
}

/** One dot per step; the current one stretches into a pill. Visited dots are clickable. */
export function ProgressDots({ step, onGoto }: ProgressDotsProps) {
  const { t } = useTranslation('onboarding');
  return (
    <nav aria-label={t('progress')} className="flex items-center gap-1.5">
      {STEPS.map((id, index) => (
        <button
          key={id}
          type="button"
          disabled={index > step}
          aria-current={index === step ? 'step' : undefined}
          aria-label={t('stepOf', { current: index + 1, total: STEPS.length })}
          onClick={() => onGoto(index)}
          className="group flex h-5 items-center justify-center px-0.5 outline-none disabled:cursor-default"
        >
          <span
            className={cn(
              'block h-1.5 rounded-full transition-all duration-240 ease-out group-focus-visible:ring-2 group-focus-visible:ring-line-strong',
              index === step
                ? 'w-5 bg-fg'
                : index < step
                  ? 'w-1.5 bg-fg-muted group-hover:bg-fg-secondary'
                  : 'w-1.5 bg-line-strong',
            )}
          />
        </button>
      ))}
    </nav>
  );
}
