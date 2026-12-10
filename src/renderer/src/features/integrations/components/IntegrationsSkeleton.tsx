import { Skeleton } from '@/design-system/primitives';

/** Rail + card grid placeholders while the catalog loads. */
export function IntegrationsSkeleton() {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-45 shrink-0 flex-col gap-2 border-r border-line px-4 py-5">
        {Array.from({ length: 7 }, (_, index) => (
          <Skeleton key={index} className="h-4 w-full" />
        ))}
      </div>
      <div className="grid flex-1 grid-cols-[repeat(auto-fill,minmax(260px,1fr))] content-start gap-3 p-6">
        {Array.from({ length: 9 }, (_, index) => (
          <div key={index} className="flex h-36 flex-col gap-3 rounded-lg border border-line p-4">
            <div className="flex items-center gap-3">
              <Skeleton className="size-9 rounded-lg" />
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton lines={2} />
          </div>
        ))}
      </div>
    </div>
  );
}
