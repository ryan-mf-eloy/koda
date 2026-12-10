import { Shimmer } from '@/design-system/motion';

export interface StatusLineProps {
  line?: string;
  live: boolean;
}

/** Quiet one-line activity next to the title; shimmers while live. */
export function StatusLine({ line, live }: StatusLineProps) {
  if (!line) return null;
  return (
    <span
      className="hidden min-w-0 items-center gap-2 text-xs text-fg-muted lg:flex"
      aria-live="polite"
    >
      <span aria-hidden className="size-0.75 shrink-0 rounded-full bg-fg-faint" />
      {live ? (
        <Shimmer className="truncate">{line}</Shimmer>
      ) : (
        <span className="truncate">{line}</span>
      )}
    </span>
  );
}
