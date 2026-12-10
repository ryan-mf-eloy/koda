import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { ReasoningEffort } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import { effortLevels, effortStepFromRatio, nextEffortStep } from './effort-levels';
import './EffortSlider.css';

export interface EffortSliderProps {
  value: ReasoningEffort;
  onValueChange: (effort: ReasoningEffort) => void;
  /** Translated level names, also spoken as the slider's value. */
  labels: Record<ReasoningEffort, string>;
  'aria-label': string;
  /** Caption over the low end, e.g. "Faster". */
  startLabel?: string;
  /** Caption over the high end, e.g. "Smarter". */
  endLabel?: string;
  /** `sm` fits popovers (chat composer). */
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
}

const last = effortLevels.length - 1;

/**
 * The Low → Max effort control: a thick rounded track filled with a dither that gets denser
 * and more saturated with the level. At Max the pattern flows and the thumb glows.
 */
export function EffortSlider({
  value,
  onValueChange,
  labels,
  'aria-label': ariaLabel,
  startLabel,
  endLabel,
  size = 'md',
  disabled,
  className,
}: EffortSliderProps) {
  const reduced = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const index = Math.max(0, effortLevels.indexOf(value));
  const isMax = index === last;
  const burst = useMaxBurst(isMax && !reduced);

  const commit = (next: number) => {
    const effort = effortLevels[next];
    if (effort && effort !== value) onValueChange(effort);
  };

  const fromPointer = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const edge = rect.height / 2;
    const ratio = (clientX - rect.left - edge) / Math.max(1, rect.width - edge * 2);
    commit(effortStepFromRatio(ratio));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    trackRef.current?.querySelector<HTMLElement>('[role="slider"]')?.focus();
    setDragging(true);
    fromPointer(event.clientX);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const next = nextEffortStep(index, event.key);
    if (next === null) return;
    event.preventDefault();
    commit(next);
  };

  const showCaptions = Boolean(startLabel || endLabel);

  return (
    <div
      data-size={size}
      data-level={effortLevels[index]}
      data-disabled={disabled || undefined}
      data-reduced={reduced || undefined}
      className={cn(
        'effort-slider flex w-full min-w-0 flex-col',
        size === 'md' ? 'gap-2' : 'gap-1.5',
        disabled && 'opacity-50',
        className,
      )}
    >
      {showCaptions ? (
        <div
          className="flex items-center justify-between text-2xs font-medium text-fg-muted"
          aria-hidden
        >
          <span>{startLabel}</span>
          <span>{endLabel}</span>
        </div>
      ) : null}
      <div
        ref={trackRef}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => dragging && fromPointer(event.clientX)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        style={{ '--effort-ratio': index / last } as CSSProperties}
        className={cn(
          'effort-track relative w-full touch-none rounded-full select-none',
          disabled ? 'pointer-events-none' : 'cursor-pointer',
        )}
      >
        <div className="effort-fill pointer-events-none absolute inset-y-0 left-0 overflow-hidden rounded-full">
          <span className="effort-dither absolute inset-0" />
          <span className="effort-dither effort-dither-dense absolute inset-0" />
          {isMax && !reduced ? <span className="effort-flow absolute inset-0" /> : null}
          {burst ? <span key={burst} className="effort-burst absolute inset-0" /> : null}
        </div>
        {effortLevels.map((level, step) => (
          <span
            key={level}
            aria-hidden
            data-on={step <= index || undefined}
            style={{ '--effort-step': step / last } as CSSProperties}
            className="effort-step pointer-events-none absolute top-1/2 rounded-full"
          />
        ))}
        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={index}
          aria-valuetext={labels[effortLevels[index] ?? 'low']}
          aria-orientation="horizontal"
          aria-disabled={disabled || undefined}
          onKeyDown={onKeyDown}
          data-dragging={dragging || undefined}
          className="effort-thumb absolute top-1/2 rounded-full outline-none"
        />
      </div>
      <div className="effort-marks relative" aria-hidden>
        {effortLevels.map((level, step) => (
          <span
            key={level}
            data-current={step === index || undefined}
            style={{ '--effort-step': step / last } as CSSProperties}
            className={cn(
              'effort-mark absolute top-0 whitespace-nowrap',
              size === 'md' ? 'text-xs' : 'text-2xs',
            )}
          >
            {labels[level]}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A counter that ticks each time Max is reached, to replay the one-shot burst. */
function useMaxBurst(active: boolean) {
  const [count, setCount] = useState(0);
  const was = useRef(active);
  useEffect(() => {
    if (active && !was.current) setCount((n) => n + 1);
    was.current = active;
  }, [active]);
  return active ? count : 0;
}
