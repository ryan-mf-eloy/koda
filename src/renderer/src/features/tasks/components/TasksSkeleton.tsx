import { Skeleton } from '@/design-system/primitives';

const cards = [3, 2, 3, 1];

/** Board-shaped placeholder while tasks load. */
export function TasksSkeleton() {
  return (
    <div className="flex h-full gap-2 overflow-hidden px-4 pt-3" aria-hidden>
      {cards.map((count, column) => (
        <div key={column} className="flex w-[280px] shrink-0 flex-col gap-2 px-1.5">
          <div className="flex h-9 items-center gap-2 px-1">
            <Skeleton className="size-3.5 rounded-full" />
            <Skeleton className="h-3 w-20" />
          </div>
          {Array.from({ length: count }, (_, i) => (
            <div
              key={i}
              className="flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-3"
            >
              <Skeleton className="h-2.5 w-14" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-2/3" />
              <div className="flex items-center gap-2 pt-1">
                <Skeleton className="size-5 rounded-full" />
                <Skeleton className="h-2.5 w-8" />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
