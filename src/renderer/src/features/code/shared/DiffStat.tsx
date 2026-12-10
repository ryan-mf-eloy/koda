import { cn } from '@/shared/lib/cn';

export interface DiffStatProps {
  added: number;
  removed: number;
  className?: string;
}

/** `+14 −3` in mono, green and red. */
export function DiffStat({ added, removed, className }: DiffStatProps) {
  return (
    <span className={cn('inline-flex shrink-0 gap-1.5 font-mono text-xs tabular', className)}>
      {added > 0 || removed === 0 ? <span className="text-success">+{added}</span> : null}
      {removed > 0 ? <span className="text-danger">−{removed}</span> : null}
    </span>
  );
}
