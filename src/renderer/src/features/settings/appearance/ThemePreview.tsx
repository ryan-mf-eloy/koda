import { cn } from '@/shared/lib/cn';

export interface ThemePreviewProps {
  theme: 'dark' | 'light';
  className?: string;
}

/**
 * A tiny window drawn with the real tokens of the given theme. Uses the raw
 * `--bg-*` variables (not the `bg-*` aliases, which resolve at :root) so the
 * `data-theme` wrapper re-themes it.
 */
export function ThemePreview({ theme, className }: ThemePreviewProps) {
  return (
    <div
      data-theme={theme}
      className={cn('flex h-full w-full bg-(--bg-frame) p-1.5', className)}
      aria-hidden
    >
      <div className="flex w-1/4 flex-col gap-1 pt-1 pr-1.5">
        <span className="h-1.5 w-3/4 rounded-full bg-(--fg-faint)/50" />
        <span className="h-1.5 w-full rounded-full bg-(--bg-selected)" />
        <span className="h-1.5 w-2/3 rounded-full bg-(--fg-faint)/40" />
        <span className="h-1.5 w-4/5 rounded-full bg-(--fg-faint)/40" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 rounded-md border border-(--line) bg-(--bg-canvas) p-2">
        <span className="h-1.5 w-1/3 rounded-full bg-(--fg-muted)/70" />
        <div className="flex flex-1 flex-col gap-1 rounded-sm border border-(--line) bg-(--bg-surface) p-1.5">
          <span className="h-1 w-full rounded-full bg-(--fg-faint)/40" />
          <span className="h-1 w-4/5 rounded-full bg-(--fg-faint)/40" />
          <span className="h-1 w-2/3 rounded-full bg-(--fg-faint)/40" />
        </div>
        <div className="flex justify-end gap-1">
          <span className="h-2.5 w-6 rounded-xs bg-(--bg-hover)" />
          <span className="h-2.5 w-8 rounded-xs bg-(--accent)" />
        </div>
      </div>
    </div>
  );
}
