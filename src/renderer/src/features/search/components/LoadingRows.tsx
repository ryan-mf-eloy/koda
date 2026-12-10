import { Skeleton } from '@/design-system/primitives';

/** Placeholder rows while the index loads. */
export function LoadingRows() {
  return (
    <div aria-hidden className="flex flex-col gap-1 p-2">
      <Skeleton className="mx-3 my-2 h-3 w-20" />
      {[60, 44, 52, 38].map((width) => (
        <div key={width} className="flex h-10 items-center gap-3 px-3">
          <Skeleton className="size-5 rounded-full" />
          <Skeleton className="h-3" style={{ width: `${width}%` }} />
        </div>
      ))}
    </div>
  );
}
