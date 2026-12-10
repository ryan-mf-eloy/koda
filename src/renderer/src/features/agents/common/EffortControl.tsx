import { useTranslation } from 'react-i18next';
import type { ReasoningEffort } from '@/domain';
import { EffortSlider } from '@/design-system/primitives';
import { useEffortLabels } from './use-effort-labels';

export interface EffortControlProps {
  value: ReasoningEffort;
  onChange: (effort: ReasoningEffort) => void;
}

/** Faster ↔ Smarter effort slider with a quiet one-line explanation of the selected level. */
export function EffortControl({ value, onChange }: EffortControlProps) {
  const { t } = useTranslation('agents');
  const labels = useEffortLabels();
  return (
    <div className="flex flex-col gap-2.5">
      <EffortSlider
        value={value}
        onValueChange={onChange}
        labels={labels}
        aria-label={t('model.effort')}
        startLabel={t('model.faster')}
        endLabel={t('model.smarter')}
      />
      <p className="text-xs text-fg-muted">{t(`model.efforts.${value}.description`)}</p>
    </div>
  );
}
