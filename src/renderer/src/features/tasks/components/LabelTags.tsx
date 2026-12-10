import { Tag } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { labelHue } from '../lib/meta';

export interface LabelTagsProps {
  labels: string[];
  /** Show at most this many, then "+N". */
  max?: number;
  size?: 'sm' | 'md';
  className?: string;
}

/** A task's labels as small tags with a stable color dot. */
export function LabelTags({ labels, max = 3, size = 'sm', className }: LabelTagsProps) {
  if (labels.length === 0) return null;
  const shown = labels.slice(0, max);
  const rest = labels.length - shown.length;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-1', className)}>
      {shown.map((label) => (
        <Tag key={label} size={size} hue={labelHue(label)}>
          {label}
        </Tag>
      ))}
      {rest > 0 ? (
        <Tag size={size} className="text-fg-muted">
          +{rest}
        </Tag>
      ) : null}
    </div>
  );
}
