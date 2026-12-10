import { Shuffle } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentMood, MascotSpec } from '@/domain';
import { Button } from '@/design-system/primitives';
import { Mascot, MascotPicker, mascotPalette } from '@/design-system/mascots';
import { surpriseMascot } from '../lib/mascot';
import { MoodStrip } from './MoodStrip';

export interface MascotStudioProps {
  value: MascotSpec;
  onChange: (next: MascotSpec) => void;
  /** Accessible name of the big preview (the agent's name). */
  name: string;
  /** Show the mood strip under the preview. Off where the page already shows one. */
  moods?: boolean;
  /** Show the big preview. Off where the page already shows one (creation flow). */
  preview?: boolean;
}

/**
 * The character picker: a big live preview that follows the pointer, a mood strip to try states,
 * "Surprise me", then colour, shape and one accessory. Nothing else is editable on purpose.
 */
export function MascotStudio({
  value,
  onChange,
  name,
  moods = true,
  preview = true,
}: MascotStudioProps) {
  const { t } = useTranslation('agents');
  const [mood, setMood] = useState<AgentMood>('idle');
  const palette = mascotPalette(value.hue);
  const surprise = (
    <Button
      size="sm"
      variant="secondary"
      icon={<Shuffle strokeWidth={1.75} />}
      onClick={() => onChange(surpriseMascot(value))}
    >
      {t('identity.surprise')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      {preview ? (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div
            className="relative flex h-72 items-center justify-center"
            style={{
              background: `radial-gradient(circle at 50% 55%, ${palette.soft}, transparent 68%)`,
            }}
          >
            <Mascot spec={value} mood={mood} size="hero" label={name} />
            <div className="absolute top-3 right-3">{surprise}</div>
          </div>
          {moods ? (
            <MoodStrip
              spec={value}
              value={mood}
              onChange={setMood}
              columns={8}
              className="border-t border-line p-2"
            />
          ) : null}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">{t('identity.look')}</span>
          {surprise}
        </div>
      )}
      <MascotPicker
        preview={false}
        value={value}
        onChange={onChange}
        labels={{ shuffle: t('identity.surprise') }}
      />
    </div>
  );
}
