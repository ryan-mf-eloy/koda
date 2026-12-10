import { Skeleton } from '@/design-system/primitives';

export function AgentCardSkeleton() {
  return (
    <div className="flex flex-col rounded-xl border border-line bg-surface" aria-hidden>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex gap-3">
          <Skeleton className="size-[72px] rounded-2xl" />
          <div className="flex flex-1 flex-col gap-2 pt-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton lines={2} />
          </div>
        </div>
        <Skeleton className="h-3 w-2/3" />
      </div>
      <div className="h-10 border-t border-line" />
    </div>
  );
}
