import type { CSSProperties } from 'react';

export interface ThemePreviewProps {
  theme: 'dark' | 'light';
}

/**
 * Tailwind's color utilities resolve their variables at :root, so a nested `data-theme` alone does
 * not re-theme them. Re-pointing the few utilities used here at the theme's raw tokens does.
 */
const rescoped = {
  '--color-frame': 'var(--bg-frame)',
  '--color-canvas': 'var(--bg-canvas)',
  '--color-line': 'var(--line)',
  '--color-line-strong': 'var(--line-strong)',
  '--color-accent': 'var(--accent)',
} as CSSProperties;

/** A tiny window drawn with the real tokens of a theme. */
export function ThemePreview({ theme }: ThemePreviewProps) {
  return (
    <div data-theme={theme} style={rescoped} className="flex h-full w-full gap-1 bg-frame p-1.5">
      <div className="flex w-1/4 flex-col gap-1 rounded-xs p-1">
        <div className="h-1 w-full rounded-full bg-line-strong" />
        <div className="h-1 w-3/4 rounded-full bg-line" />
        <div className="h-1 w-4/5 rounded-full bg-line" />
      </div>
      <div className="flex flex-1 flex-col gap-1 rounded-sm bg-canvas p-1.5">
        <div className="h-1.5 w-3/4 rounded-full bg-line-strong" />
        <div className="h-1.5 w-1/2 rounded-full bg-line" />
        <div className="mt-auto h-2.5 w-7 self-end rounded-xs bg-accent" />
      </div>
    </div>
  );
}
