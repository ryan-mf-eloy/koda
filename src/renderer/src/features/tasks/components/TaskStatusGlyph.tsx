import type { TaskStatus } from '@/domain';
import { StatusGlyph } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';

export interface TaskStatusGlyphProps {
  status: TaskStatus;
  size?: number;
  /** Translated status name; decorative when omitted. */
  label?: string;
  className?: string;
}

/** Shape + color per task status. Progress reads as a filling circle; closed states are solid. */
export function TaskStatusGlyph({ status, size = 14, label, className }: TaskStatusGlyphProps) {
  if (status === 'needs-you' || status === 'done') {
    return <StatusGlyph status={status} size={size} label={label} className={className} />;
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-status={status}
      className={cn('shrink-0', className)}
    >
      <Shape status={status} />
    </svg>
  );
}

function Shape({ status }: { status: TaskStatus }) {
  switch (status) {
    case 'planned':
      return (
        <circle
          cx="8"
          cy="8"
          r="6"
          strokeWidth="1.5"
          strokeDasharray="2.4 2.3"
          strokeLinecap="round"
          className="stroke-fg-muted"
        />
      );
    case 'in-progress':
      return (
        <>
          <circle cx="8" cy="8" r="6" strokeWidth="1.5" className="stroke-warning" />
          <path d="M8 4.5a3.5 3.5 0 0 1 0 7z" className="fill-warning" />
        </>
      );
    case 'in-review':
      return (
        <>
          <circle cx="8" cy="8" r="6" strokeWidth="1.5" className="stroke-info" />
          <path d="M8 4.5a3.5 3.5 0 1 1 -3.5 3.5H8z" className="fill-info" />
        </>
      );
    case 'cancelled':
      return (
        <>
          <circle cx="8" cy="8" r="7" className="fill-fg-faint" />
          <path
            d="M5.9 5.9l4.2 4.2m0-4.2l-4.2 4.2"
            strokeWidth="1.6"
            strokeLinecap="round"
            className="stroke-canvas"
          />
        </>
      );
    default:
      return null;
  }
}
