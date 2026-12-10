import { Pause, Play, RotateCcw } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { useBlocksT } from '../use-blocks-t';
import { formatAudioTime } from './audio';
import { usePlayback } from './use-playback';

export interface VideoPlayerProps {
  poster: string;
  /** Describes the video; also names the play button. */
  title: string;
  durationSeconds: number;
  /** Start playing on mount (the lightbox opens a video already playing). */
  autoPlay?: boolean;
  className?: string;
  /** Classes for the poster image (size, fit). */
  imageClassName?: string;
}

/**
 * Inline video (simulated: no media is loaded in this phase). Idle it is a poster with a play
 * button and the length; playing, the poster drifts slowly under a control bar with the time.
 */
export function VideoPlayer({
  poster,
  title,
  durationSeconds,
  autoPlay,
  className,
  imageClassName,
}: VideoPlayerProps) {
  const { t } = useBlocksT();
  const reduced = useReducedMotion();
  const playback = usePlayback(durationSeconds, 1, autoPlay);
  const { playing, position, ended } = playback;
  const started = position > 0 || playing;
  const progress = durationSeconds ? (position / durationSeconds) * 100 : 0;

  return (
    <div className={cn('group/video relative overflow-hidden bg-inset', className)}>
      <img
        src={poster}
        alt=""
        className={cn(
          'block size-full object-cover',
          !reduced && 'transition-transform ease-linear',
          imageClassName,
        )}
        style={
          reduced
            ? undefined
            : {
                transform: `scale(${1 + (progress / 100) * 0.08})`,
                transitionDuration: playing ? '120ms' : '0ms',
              }
        }
      />
      {!started ? (
        <button
          type="button"
          onClick={playback.toggle}
          aria-label={t('video.play', { title })}
          className="absolute inset-0 flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-line-strong focus-visible:ring-inset"
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-canvas/75 text-fg shadow-md backdrop-blur-sm transition-transform duration-(--duration-fast) ease-out group-hover/video:scale-105">
            <Play strokeWidth={1.75} className="ml-0.5 size-5" fill="currentColor" />
          </span>
          <span className="absolute right-2 bottom-2 rounded-sm bg-canvas/75 px-1.5 py-0.5 text-2xs font-medium text-fg tabular backdrop-blur-sm">
            {formatAudioTime(durationSeconds)}
          </span>
        </button>
      ) : (
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-linear-to-t from-canvas/85 to-transparent px-2.5 pt-6 pb-2">
          <button
            type="button"
            onClick={playback.toggle}
            aria-label={ended ? t('video.replay') : playing ? t('video.pause') : t('audio.play')}
            aria-pressed={playing}
            className="flex size-7 shrink-0 items-center justify-center rounded-full text-fg transition-colors duration-(--duration-fast) hover:bg-hover"
          >
            {ended ? (
              <RotateCcw strokeWidth={1.75} className="size-3.5" />
            ) : playing ? (
              <Pause strokeWidth={1.75} className="size-3.5" fill="currentColor" />
            ) : (
              <Play strokeWidth={1.75} className="ml-px size-3.5" fill="currentColor" />
            )}
          </button>
          <span
            role="progressbar"
            aria-label={t('audio.seek')}
            aria-valuemin={0}
            aria-valuemax={Math.round(durationSeconds)}
            aria-valuenow={Math.round(position)}
            aria-valuetext={formatAudioTime(position)}
            className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-fg/20"
          >
            <span className="block h-full rounded-full bg-fg" style={{ width: `${progress}%` }} />
          </span>
          <span className="shrink-0 text-2xs font-medium text-fg tabular">
            {formatAudioTime(position)} / {formatAudioTime(durationSeconds)}
          </span>
        </div>
      )}
    </div>
  );
}
