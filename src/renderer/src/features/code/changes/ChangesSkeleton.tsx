import { Skeleton } from '@/design-system/primitives';

/** Placeholder shaped like the file list and diff. */
export function ChangesSkeleton() {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-[280px] shrink-0 flex-col gap-2 border-r border-line p-3">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mb-3 h-3 w-24" />
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-5 w-full" />
        ))}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <Skeleton className="mb-2 h-5 w-72" />
        {Array.from({ length: 14 }, (_, i) => (
          <Skeleton key={i} className="h-3.5" style={{ width: `${40 + ((i * 37) % 50)}%` }} />
        ))}
      </div>
    </div>
  );
}
