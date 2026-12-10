import { Card, Skeleton } from '@/design-system/primitives';

/** Placeholder shaped like the overview: four stat cards, a chart and two half cards. */
export function ReportsSkeleton() {
  return (
    <div className="@container flex flex-col gap-4" aria-hidden>
      <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="gap-3 p-4">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-8 w-full" />
          </Card>
        ))}
      </div>
      <Card className="gap-4 p-4">
        <div className="flex justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-6 w-48" />
        </div>
        <Skeleton className="h-70 w-full" />
      </Card>
      <div className="grid gap-4 @4xl:grid-cols-2">
        {[0, 1].map((i) => (
          <Card key={i} className="gap-3 p-4">
            <Skeleton className="h-4 w-28" />
            <Skeleton lines={5} />
          </Card>
        ))}
      </div>
    </div>
  );
}
