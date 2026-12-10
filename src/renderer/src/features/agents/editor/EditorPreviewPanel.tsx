import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentMood } from '@/domain';
import { KeyValue, Meter } from '@/design-system/primitives';
import { Mascot, mascotPalette } from '@/design-system/mascots';
import { services, useResource } from '@/services';
import { formatPercent, formatTokens } from '@/shared/lib/format';
import { useDraft } from '../store/draft-context';
import { MoodStrip } from '../common/MoodStrip';

/** Right panel on the editor: the draft agent, live, in any mood. */
export function EditorPreviewPanel() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const [mood, setMood] = useState<AgentMood | null>(null);
  const models = useResource(() => services.providers.models(), []);
  const model = models.data?.find((item) => item.id === draft.modelId);
  const palette = mascotPalette(draft.mascot.hue);
  const shown = mood ?? draft.mood;

  return (
    <div className="flex flex-col gap-4 p-3">
      <h2 className="px-1 text-2xs font-medium text-fg-muted">{t('editor.preview')}</h2>
      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <div
          className="flex h-52 items-center justify-center"
          style={{
            background: `radial-gradient(circle at 50% 55%, ${palette.soft}, transparent 70%)`,
          }}
        >
          <Mascot spec={draft.mascot} mood={shown} size="hero" label={draft.name} />
        </div>
        <div className="flex flex-col items-center gap-0.5 border-t border-line px-4 py-3 text-center">
          <span className="truncate text-base font-medium">{draft.name}</span>
          <span className="truncate text-xs text-fg-muted">{draft.role}</span>
        </div>
      </div>
      <MoodStrip
        spec={draft.mascot}
        value={shown}
        onChange={setMood}
        className="grid-cols-4! sm:grid-cols-4!"
      />
      <KeyValue
        className="px-1"
        items={[
          { label: t('model.model'), value: model?.name ?? draft.modelId },
          { label: t('model.effort'), value: t(`model.efforts.${draft.effort}.label`) },
          { label: t('sections.memory'), value: t('memory.count', { count: draft.memory.length }) },
          {
            label: t('sections.tools'),
            value: draft.tools.filter((tool) => tool.access !== 'off').length,
          },
        ]}
      />
      <div className="flex flex-col gap-1.5 px-1">
        <div className="flex items-center justify-between text-xs text-fg-muted">
          <span>{t('model.contextUsage')}</span>
          <span className="tabular">
            {formatPercent(draft.contextUsage)}
            {model ? ` · ${formatTokens(model.contextWindow * draft.contextUsage)}` : ''}
          </span>
        </div>
        <Meter
          value={draft.contextUsage}
          warnAt={0.8}
          criticalAt={0.9}
          aria-label={t('model.contextUsage')}
        />
      </div>
    </div>
  );
}
