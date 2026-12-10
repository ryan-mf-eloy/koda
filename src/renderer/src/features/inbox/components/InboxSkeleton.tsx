import { Skeleton } from '@/design-system/primitives';

/** Loading layout: list rows on the left, a preview block on the right. */
export function InboxSkeleton({ wide }: { wide: boolean }) {
  return (
    <div aria-hidden className="flex min-h-0 flex-1">
      <div className={wide ? 'w-[420px] border-r border-line p-2' : 'flex-1 p-2'}>
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="flex h-14 items-center gap-3 px-4">
            <Skeleton className="size-7 rounded-md" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3 w-3/5" />
              <Skeleton className="h-2.5 w-4/5" />
            </div>
          </div>
        ))}
      </div>
      {wide ? (
        <div className="flex flex-1 flex-col gap-4 px-8 py-7">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-8 w-40" />
          <Skeleton lines={3} />
          <Skeleton className="h-36 w-full rounded-lg" />
        </div>
      ) : null}
    </div>
  );
}
