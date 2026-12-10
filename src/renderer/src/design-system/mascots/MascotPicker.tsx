import type { ReactNode } from 'react';
import type { MascotSpec } from '@/domain';
import { hues } from '@/design-system/tokens';
import { cn } from '@/shared/lib/cn';
import { hueColor, mascotPalette } from './color';
import { Mascot } from './Mascot';
import { mascotEyes, randomMascot } from './seed';
import { mascotShapes } from './shapes';

export interface MascotPickerLabels {
  shape: string;
  color: string;
  eyes: string;
  shuffle: string;
}

export interface MascotPickerProps {
  value: MascotSpec;
  onChange: (next: MascotSpec) => void;
  labels: MascotPickerLabels;
  className?: string;
}

const option =
  'flex items-center justify-center rounded-lg border border-transparent bg-inset transition-colors duration-[var(--duration-fast)] hover:bg-hover focus-visible:outline-2 aria-pressed:border-line-strong aria-pressed:bg-selected';

const hueTrack = `linear-gradient(to right, ${Array.from({ length: 13 }, (_, i) => hueColor(i * 30, { l: 0.74, c: 0.14 })).join(', ')})`;

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-xs font-medium text-fg-secondary">{label}</span>
      {children}
    </div>
  );
}

/** Controlled mascot editor for creating an agent: live preview, shape, color, eyes and shuffle. */
export function MascotPicker({ value, onChange, labels, className }: MascotPickerProps) {
  const set = (patch: Partial<MascotSpec>) => onChange({ ...value, ...patch });
  const palette = mascotPalette(value.hue);

  return (
    <div className={cn('flex flex-wrap gap-6', className)}>
      <div className="flex flex-col items-center gap-3">
        <div
          className="flex size-52 items-center justify-center rounded-2xl border border-line"
          style={{
            background: `radial-gradient(circle at 50% 40%, ${palette.soft}, transparent 70%)`,
          }}
        >
          <Mascot spec={value} size="hero" mood="idle" />
        </div>
        <button
          type="button"
          onClick={() => onChange(randomMascot(Math.random().toString(36).slice(2, 10)))}
          className="inline-flex h-control-md items-center gap-2 rounded-md border border-line-strong px-3 text-sm font-medium text-fg hover:bg-hover active:scale-[0.97]"
        >
          <svg
            viewBox="0 0 16 16"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M2 4.5h2.2c1.4 0 2.3.6 3 1.7l1.6 2.6c.7 1.1 1.6 1.7 3 1.7H14M2 11.5h2.2c1 0 1.8-.3 2.4-1M14 4.5h-2.2c-1 0-1.8.3-2.4 1M12 2.5l2 2-2 2M12 9.5l2 2-2 2" />
          </svg>
          {labels.shuffle}
        </button>
      </div>

      <div className="flex min-w-64 flex-1 flex-col gap-5">
        <Group label={labels.shape}>
          <div className="grid grid-cols-9 gap-1.5">
            {mascotShapes.map((shape) => (
              <button
                key={shape}
                type="button"
                aria-label={shape}
                aria-pressed={value.shape === shape}
                onClick={() => set({ shape })}
                className={cn(option, 'aspect-square')}
              >
                <Mascot spec={{ ...value, shape }} size="md" animated={false} />
              </button>
            ))}
          </div>
        </Group>

        <Group label={labels.color}>
          <div className="flex flex-wrap items-center gap-1.5">
            {Object.entries(hues).map(([name, hue]) => (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={Math.round(value.hue) === hue}
                onClick={() => set({ hue })}
                className="size-6 rounded-full ring-offset-2 ring-offset-surface transition-transform duration-[var(--duration-fast)] hover:scale-110 aria-pressed:ring-2 aria-pressed:ring-fg"
                style={{
                  background: `linear-gradient(135deg, ${mascotPalette(hue).bodyLight}, ${mascotPalette(hue).bodyDark})`,
                }}
              />
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={359}
            value={Math.round(value.hue)}
            aria-label={labels.color}
            onChange={(event) => set({ hue: Number(event.target.value) })}
            className="km-hue-slider h-3 w-full appearance-none rounded-full"
            style={{ background: hueTrack }}
          />
        </Group>

        <Group label={labels.eyes}>
          <div className="flex gap-1.5">
            {mascotEyes.map((eyes) => (
              <button
                key={eyes}
                type="button"
                aria-label={eyes}
                aria-pressed={value.eyes === eyes}
                onClick={() => set({ eyes })}
                className={cn(option, 'size-12')}
              >
                <Mascot spec={{ ...value, eyes }} size="lg" animated={false} />
              </button>
            ))}
          </div>
        </Group>
      </div>
    </div>
  );
}
