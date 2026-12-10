import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentMood } from '@/domain';
import { Shuffle } from 'lucide-react';
import { Button, Field, Input, Textarea } from '@/design-system/primitives';
import { Mascot, MascotPicker, mascotPalette, randomMascot } from '@/design-system/mascots';
import { useDraft } from '../store/draft-context';
import { MoodStrip } from '../common/MoodStrip';
import { SectionFrame } from './SectionFrame';

export function IdentitySection() {
  const { t } = useTranslation('agents');
  const draft = useDraft((state) => state.draft);
  const set = useDraft((state) => state.set);
  const [mood, setMood] = useState<AgentMood>('idle');
  const palette = mascotPalette(draft.mascot.hue);

  return (
    <SectionFrame section="identity">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label={t('identity.name')}
          error={draft.name.trim() ? undefined : t('create.errors.nameRequired')}
        >
          <Input
            value={draft.name}
            maxLength={40}
            onChange={(event) => set('name', event.target.value)}
          />
        </Field>
        <Field label={t('identity.role')}>
          <Input value={draft.role} onChange={(event) => set('role', event.target.value)} />
        </Field>
      </div>
      <Field label={t('identity.description')} hint={t('identity.descriptionHint')}>
        <Textarea
          autoGrow
          minRows={2}
          value={draft.description}
          onChange={(event) => set('description', event.target.value)}
        />
      </Field>

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-medium">{t('identity.look')}</h3>
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div
            className="relative flex h-56 items-center justify-center border-b border-line"
            style={{
              background: `radial-gradient(circle at 50% 55%, ${palette.soft}, transparent 65%)`,
            }}
          >
            <Mascot spec={draft.mascot} mood={mood} size="hero" label={draft.name} />
            <Button
              size="sm"
              variant="secondary"
              className="absolute top-3 right-3"
              icon={<Shuffle strokeWidth={1.75} />}
              onClick={() => set('mascot', randomMascot(`${draft.id}-${Date.now().toString(36)}`))}
            >
              {t('identity.shuffle')}
            </Button>
          </div>
          <MoodStrip
            spec={draft.mascot}
            value={mood}
            onChange={setMood}
            columns={4}
            className="p-2"
          />
        </div>
        <MascotPicker
          className="rounded-xl border border-line bg-surface p-4 [&>div:first-child]:hidden"
          value={draft.mascot}
          onChange={(mascot) => set('mascot', mascot)}
          labels={{
            shape: t('identity.shape'),
            color: t('identity.color'),
            eyes: t('identity.eyes'),
            shuffle: t('identity.shuffle'),
          }}
        />
      </div>
    </SectionFrame>
  );
}
