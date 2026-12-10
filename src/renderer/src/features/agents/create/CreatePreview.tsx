import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentMood } from '@/domain';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { Mascot, mascotPalette } from '@/design-system/mascots';
import { TypingDots } from '@/design-system/motion';
import type { CreationForm, CreationStep } from '../lib/creation';
import { MoodStrip } from '../common/MoodStrip';

export interface CreatePreviewProps {
  form: CreationForm;
  step: CreationStep;
  generating: boolean;
}

const moodForStep: Record<CreationStep, AgentMood> = {
  start: 'idle',
  identity: 'speaking',
  brain: 'thinking',
  abilities: 'working',
  review: 'waiting',
};

/** Sticky live preview: the mascot in the chosen mood, name, role and a first message. */
export function CreatePreview({ form, step, generating }: CreatePreviewProps) {
  const { t } = useTranslation('agents');
  const [override, setOverride] = useState<{ step: CreationStep; mood: AgentMood } | null>(null);
  const mood: AgentMood = generating
    ? 'thinking'
    : override?.step === step
      ? override.mood
      : moodForStep[step];
  const palette = mascotPalette(form.mascot.hue);
  const name = form.name.trim() || t('create.preview.unnamed');
  const tools = form.tools.filter((tool) => tool.access !== 'off');

  return (
    <aside
      className="w-full min-w-0 lg:sticky lg:top-0 lg:w-[400px] lg:shrink-0"
      aria-label={t('create.preview.label')}
    >
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div
          className="flex h-64 items-center justify-center"
          style={{
            background: `radial-gradient(circle at 50% 55%, ${palette.soft}, transparent 70%)`,
          }}
        >
          <Mascot spec={form.mascot} mood={mood} size="hero" label={name} />
        </div>
        <div className="flex flex-col gap-4 border-t border-line p-5">
          <div className="flex flex-col gap-0.5 text-center">
            <h2 className="truncate text-xl font-semibold tracking-tight">{name}</h2>
            <p className="truncate text-sm text-fg-muted">
              {form.role.trim() || t('create.preview.noRole')}
            </p>
          </div>
          <div className="flex items-end gap-2">
            <Mascot spec={form.mascot} mood="idle" size="md" animated={false} />
            <div className="min-w-0 flex-1 rounded-bubble rounded-bl-sm bg-raised px-3.5 py-2.5 text-sm text-fg">
              {generating ? (
                <TypingDots />
              ) : (
                t(form.name.trim() ? 'create.preview.hello' : 'create.preview.helloUnnamed', {
                  name,
                  what: form.description.trim() || t('create.preview.defaultWhat'),
                })
              )}
            </div>
          </div>
          {tools.length > 0 ? (
            <div className="flex items-center justify-center gap-1.5 text-xs text-fg-muted">
              <span className="mr-0.5">{t('home.tools')}</span>
              {tools.map((tool) => (
                <span
                  key={tool.integrationId}
                  role="img"
                  aria-label={brandLabel(tool.integrationId)}
                >
                  <BrandIcon brand={tool.integrationId} size={14} />
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <MoodStrip
        className="mt-3"
        columns={4}
        spec={form.mascot}
        value={mood}
        onChange={(next) => setOverride({ step, mood: next })}
      />
    </aside>
  );
}
