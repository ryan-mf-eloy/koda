import { useTranslation } from 'react-i18next';
import { MascotLoader } from '@/design-system/mascots';
import type { StarterAgent } from '@/domain';
import { StepHeading } from './StepHeading';
import { StarterCard } from './StarterCard';

export interface TeamStepProps {
  starters: StarterAgent[] | undefined;
  selected: string[];
  onToggle: (id: string) => void;
}

const SHOWN = 6;

/** Step 3: choose the first teammates (three preselected). */
export function TeamStep({ starters, selected, onToggle }: TeamStepProps) {
  const { t } = useTranslation('onboarding');
  return (
    <div className="flex flex-col gap-5">
      <StepHeading title={t('team.title')} />
      <div className="grid grid-cols-3 gap-2">
        {starters ? (
          starters
            .slice(0, SHOWN)
            .map((starter) => (
              <StarterCard
                key={starter.id}
                starter={starter}
                selected={selected.includes(starter.id)}
                onToggle={() => onToggle(starter.id)}
              />
            ))
        ) : (
          <MascotLoader variant="inline" className="col-span-3 py-8" />
        )}
      </div>
    </div>
  );
}
