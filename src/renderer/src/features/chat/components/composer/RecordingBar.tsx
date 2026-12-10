import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/design-system/primitives';
import { useReducedMotion } from '@/shared/preferences';

const BARS = 48;

function nextLevels(previous: number[], t: number): number[] {
  // A plausible voice envelope: a slow swell plus jitter, scrolling right to left.
  const swell = 0.45 + 0.35 * Math.sin(t / 3) * Math.sin(t / 7);
  const level = Math.max(0.08, Math.min(1, swell + (Math.random() - 0.5) * 0.6));
  return [...previous.slice(1), level];
}

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export interface RecordingBarProps {
  onCancel: () => void;
}

/** Live waveform and timer shown in place of the text while dictating. */
export function RecordingBar({ onCancel }: RecordingBarProps) {
  const { t } = useTranslation('chat');
  const reduced = useReducedMotion();
  const [levels, setLevels] = useState(() => Array.from({ length: BARS }, () => 0.08));
  const [ticks, setTicks] = useState(0);

  useEffect(() => {
    const timer = setInterval(
      () => {
        setTicks((n) => n + 1);
        setLevels((previous) => nextLevels(previous, Date.now() / 100));
      },
      reduced ? 1000 : 90,
    );
    return () => clearInterval(timer);
  }, [reduced]);

  const seconds = Math.floor((ticks * (reduced ? 1000 : 90)) / 1000);

  return (
    <div
      className="flex h-11 items-center gap-3"
      role="status"
      aria-label={t('composer.recording')}
    >
      <IconButton label={t('composer.cancelRecording')} size="sm" onClick={onCancel}>
        <X strokeWidth={1.75} />
      </IconButton>
      <span className="size-2 shrink-0 animate-pulse-soft rounded-full bg-danger" aria-hidden />
      <div className="flex h-8 min-w-0 flex-1 items-center gap-0.75 overflow-hidden" aria-hidden>
        {levels.map((level, index) => (
          <span
            key={index}
            className="w-0.75 shrink-0 rounded-full bg-fg-secondary transition-[height] duration-(--duration-fast) ease-out"
            style={{ height: `${Math.round(level * 100)}%`, opacity: 0.35 + level * 0.65 }}
          />
        ))}
      </div>
      <span className="w-10 shrink-0 text-right text-sm text-fg-secondary tabular">
        {clock(seconds)}
      </span>
    </div>
  );
}
