import { AudioLines, ChevronDown, Pause, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Collapse } from '@/design-system/motion';
import { cn } from '@/shared/lib/cn';
import { BlockCard } from '../BlockCard';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { formatAudioTime, nextSpeed, type Speed } from './audio';
import { Waveform } from './Waveform';

const TICK_MS = 100;

export interface AudioBlockProps {
  block: BlockOf<'audio'>;
}

/** Voice note player (simulated with a timer): play/pause, waveform, time, speed, transcript. */
export function AudioBlock({ block }: AudioBlockProps) {
  const { t } = useBlocksT();
  const duration = block.durationSeconds;
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [speed, setSpeed] = useState<Speed>(1);
  const [showTranscript, setShowTranscript] = useState(false);
  const ended = position >= duration;
  const active = playing && !ended;

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      setPosition((value) => Math.min(duration, value + (TICK_MS / 1000) * speed));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [active, duration, speed]);

  const toggle = () => {
    if (ended) {
      setPosition(0);
      setPlaying(true);
      return;
    }
    setPlaying(!active);
  };

  const time = `${formatAudioTime(position)} / ${formatAudioTime(duration)}`;

  return (
    <BlockCard narrow className="p-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          aria-label={active ? t('audio.pause') : t('audio.play')}
          aria-pressed={active}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg shadow-sm transition-[background-color,transform] duration-(--duration-fast) hover:bg-accent-hover active:scale-[0.94]"
        >
          {active ? (
            <Pause strokeWidth={1.75} className="size-4" fill="currentColor" />
          ) : (
            <Play strokeWidth={1.75} className="ml-0.5 size-4" fill="currentColor" />
          )}
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-1.5 text-xs">
            <AudioLines strokeWidth={1.75} className="size-3.5 text-fg-muted" aria-hidden />
            <span className="truncate font-medium text-fg-secondary">{block.title}</span>
            <span className="ml-auto shrink-0 text-fg-muted tabular">{time}</span>
          </div>
          <Waveform
            bars={block.waveform}
            position={position}
            duration={duration}
            onSeek={setPosition}
            label={t('audio.seek')}
            valueText={time}
          />
        </div>
        <button
          type="button"
          onClick={() => setSpeed(nextSpeed(speed))}
          aria-label={t('audio.speed', { speed })}
          className="h-control-sm w-10 shrink-0 rounded-sm border border-line text-xs font-medium text-fg-secondary tabular transition-colors duration-(--duration-fast) hover:bg-hover hover:text-fg"
        >
          {speed}×
        </button>
      </div>
      {block.transcript ? (
        <div className="mt-2 border-t border-line pt-2">
          <button
            type="button"
            aria-expanded={showTranscript}
            onClick={() => setShowTranscript((value) => !value)}
            className="flex items-center gap-1 rounded-sm text-xs font-medium text-fg-muted transition-colors hover:text-fg"
          >
            {showTranscript ? t('audio.hideTranscript') : t('audio.showTranscript')}
            <ChevronDown
              strokeWidth={1.75}
              aria-hidden
              className={cn(
                'size-3.5 transition-transform duration-(--duration-base)',
                showTranscript && 'rotate-180',
              )}
            />
          </button>
          <Collapse open={showTranscript}>
            <p className="pt-1.5 text-sm leading-relaxed text-fg-secondary">{block.transcript}</p>
          </Collapse>
        </div>
      ) : null}
    </BlockCard>
  );
}
