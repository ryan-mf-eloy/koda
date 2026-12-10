import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentAvatar } from '@/design-system/mascots';
import { IconButton } from '@/design-system/primitives';
import { Reveal, TypingDots } from '@/design-system/motion';
import { useAgents } from '../hooks/use-agents';
import { Markdown } from '../shared/Markdown';

export interface ExplainFailureProps {
  summary: string;
  onClose: () => void;
}

/** Bolt's plain-language explanation of a failed run, "thought about" for a moment first. */
export function ExplainFailure({ summary, onClose }: ExplainFailureProps) {
  const { t } = useTranslation('code');
  const bolt = useAgents().byId.get('bolt');
  const [thinking, setThinking] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setThinking(false), 1100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="flex animate-fade-up gap-3 rounded-lg border border-ai-line bg-ai-soft p-3">
      {bolt ? (
        <AgentAvatar
          agent={bolt}
          mood={thinking ? 'thinking' : 'speaking'}
          size="md"
          showStatus={false}
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-sm font-medium text-fg">{bolt?.name}</span>
          <span className="text-ai">{t('pipelines.explanation')}</span>
        </div>
        {thinking ? (
          <TypingDots
            className="mt-1 text-ai"
            label={t('pipelines.explaining', { name: bolt?.name ?? '' })}
          />
        ) : (
          <Reveal>
            <Markdown>{summary}</Markdown>
          </Reveal>
        )}
      </div>
      <IconButton
        size="sm"
        label={t('common:actions.close')}
        onClick={onClose}
        className="-mt-1 -mr-1"
      >
        <X strokeWidth={1.75} />
      </IconButton>
    </div>
  );
}
