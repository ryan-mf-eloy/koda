import { useTranslation } from 'react-i18next';
import type { ReasoningEffort } from '@/domain';
import { EffortSlider } from '@/design-system/primitives';
import { useModelEfforts } from '@/features/providers';
import { useEffortEnds, useEffortLabels } from '@/shared/models';

export interface EffortControlProps {
  value: ReasoningEffort;
  onChange: (effort: ReasoningEffort) => void;
  /** The model whose levels the slider shows (L04 §5.6); unknown keeps the default steps. */
  modelId?: string;
}

/** Faster ↔ Smarter effort slider with a quiet one-line explanation of the selected level. */
export function EffortControl({ value, onChange, modelId }: EffortControlProps) {
  const { t } = useTranslation('agents');
  const labels = useEffortLabels();
  const ends = useEffortEnds();
  const { levels } = useModelEfforts(modelId);
  if (levels && levels.length === 0) {
    return <p className="text-xs text-fg-muted">{t('providers:no_reasoning_control')}</p>;
  }
  return (
    <div className="flex flex-col gap-2.5">
      <EffortSlider
        levels={levels}
        value={value}
        onValueChange={onChange}
        labels={labels}
        aria-label={t('model.effort')}
        startLabel={ends.start}
        endLabel={ends.end}
      />
      <p className="text-xs text-fg-muted">{t(`model.efforts.${value}.description`)}</p>
    </div>
  );
}
