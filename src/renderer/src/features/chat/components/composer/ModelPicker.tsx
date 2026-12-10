import { useTranslation } from 'react-i18next';
import { EffortPill, EffortSlider, ModelSelect } from '@/design-system/primitives';
import type { ReasoningEffort } from '@/domain';
import { useChat } from '../chat-context';
import { useEffortLabels } from './use-effort-labels';
import { useModelSelectLabels } from './use-model-select-labels';

export interface ModelPickerProps {
  modelId: string;
  effort: ReasoningEffort;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effort: ReasoningEffort) => void;
}

/** The composer's model: the rich `ModelSelect` with the effort pill in the button and the slider under the list. */
export function ModelPicker({ modelId, effort, onModelChange, onEffortChange }: ModelPickerProps) {
  const { t } = useTranslation('chat');
  const { providers } = useChat();
  const labels = useModelSelectLabels();
  const efforts = useEffortLabels();

  return (
    <ModelSelect
      variant="ghost"
      size="md"
      side="top"
      align="end"
      providers={providers}
      value={modelId}
      onValueChange={(next) => {
        if (next) onModelChange(next);
      }}
      labels={labels}
      aria-label={t('composer.model')}
      className="max-w-60 min-w-0 shrink"
      triggerAddon={
        <EffortPill
          effort={effort}
          label={efforts[effort]}
          size="sm"
          className="hidden @md:inline-flex"
        />
      }
      footer={
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-fg-secondary">{t('composer.effort')}</span>
          <EffortSlider
            size="sm"
            value={effort}
            onValueChange={onEffortChange}
            labels={efforts}
            aria-label={t('composer.effort')}
            startLabel={t('composer.faster')}
            endLabel={t('composer.smarter')}
          />
        </div>
      }
    />
  );
}
