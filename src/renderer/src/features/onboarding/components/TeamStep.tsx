import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/design-system/primitives';
import type { AgentTemplate } from '@/domain';
import { StepHeading } from './StepHeading';
import { TemplateCard } from './TemplateCard';

export interface TeamStepProps {
  templates: AgentTemplate[] | undefined;
  selected: string[];
  onToggle: (id: string) => void;
}

const SHOWN = 6;

/** Step 3: choose the first teammates (three preselected). */
export function TeamStep({ templates, selected, onToggle }: TeamStepProps) {
  const { t } = useTranslation('onboarding');
  return (
    <div className="flex flex-col gap-5">
      <StepHeading title={t('team.title')} description={t('team.description')} />
      <div className="grid grid-cols-2 gap-2">
        {templates
          ? templates
              .slice(0, SHOWN)
              .map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  selected={selected.includes(template.id)}
                  onToggle={() => onToggle(template.id)}
                />
              ))
          : Array.from({ length: SHOWN }, (_, index) => (
              <Skeleton key={index} className="h-[62px] rounded-lg" />
            ))}
      </div>
    </div>
  );
}
