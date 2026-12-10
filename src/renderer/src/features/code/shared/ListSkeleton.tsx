import { Skeleton } from '@/design-system/primitives';

export interface ListSkeletonProps {
  rows?: number;
}

/** Two-line rows, shaped like the PR, issue and pipeline lists. */
export function ListSkeleton({ rows = 6 }: ListSkeletonProps) {
  return (
    <div className="flex flex-col">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-start gap-3 border-b border-line px-6 py-3">
          <Skeleton className="size-4 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3.5" style={{ width: `${35 + ((i * 23) % 30)}%` }} />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}
