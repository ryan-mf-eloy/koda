import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/design-system/primitives';

/** Same frame as the summary: header line, then the two columns as quiet lines. */
export function HomeSkeleton() {
  const { t } = useTranslation('home');
  return (
    <div role="status" aria-label={t('loading')} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-y-8 @3xl/home:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex flex-col gap-4 @3xl/home:pr-8">
          <Skeleton className="h-4 w-20" />
          {[0, 1, 2, 3, 4].map((index) => (
            <div key={index} className="flex items-center gap-3">
              <Skeleton className="size-[34px] rounded-full" />
              <Skeleton lines={2} className="flex-1" />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-4 @3xl/home:border-l @3xl/home:border-line @3xl/home:pl-8">
          <Skeleton className="h-4 w-20" />
          <Skeleton lines={5} />
          <Skeleton className="h-4 w-20" />
          <Skeleton lines={5} />
        </div>
      </div>
    </div>
  );
}
