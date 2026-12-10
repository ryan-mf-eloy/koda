import { hueColor } from '@/design-system/mascots';
import { cn } from '@/shared/lib/cn';
import { checkerboard } from '../checkerboard';

export interface ImageThumbProps {
  hue: number;
  transparent?: boolean;
}

/** A picture: sky, sun and hills in the artifact's hue, or a cut-out sticker on a checkerboard. */
export function ImageThumb({ hue, transparent = false }: ImageThumbProps) {
  if (transparent) {
    return (
      <div className={cn(checkerboard, 'flex h-full w-full items-center justify-center')}>
        <svg viewBox="0 0 100 100" className="h-3/4" aria-hidden>
          <path
            d="M50 8c14 0 22 10 30 18s14 18 10 32-16 30-40 34S12 82 10 62 14 30 24 20 36 8 50 8Z"
            fill={hueColor(hue, { l: 0.72, c: 0.15 })}
          />
          <circle cx="40" cy="48" r="5" fill={hueColor(hue, { l: 0.95, c: 0.02 })} />
          <circle cx="60" cy="48" r="5" fill={hueColor(hue, { l: 0.95, c: 0.02 })} />
        </svg>
      </div>
    );
  }
  return (
    <svg
      viewBox="0 0 160 120"
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
      aria-hidden
    >
      <rect width="160" height="120" fill={hueColor(hue, { l: 0.82, c: 0.08 })} />
      <circle cx="118" cy="38" r="16" fill={hueColor(hue + 30, { l: 0.9, c: 0.12 })} />
      <path d="M0 90 46 50l30 26 22-18 62 44v18H0Z" fill={hueColor(hue, { l: 0.6, c: 0.14 })} />
      <path d="M0 104 34 84l40 22 36-16 50 18v8H0Z" fill={hueColor(hue, { l: 0.48, c: 0.12 })} />
    </svg>
  );
}
