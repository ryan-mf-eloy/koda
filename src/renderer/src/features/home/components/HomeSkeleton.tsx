import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/design-system/primitives';

/** Same frame as the summary: header line, then four quiet blocks. */
export function HomeSkeleton() {
  const { t } = useTranslation('home');
  return (
    <div role="status" aria-label={t('loading')} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 @3xl/home:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="flex h-60 flex-col gap-4 rounded-xl border border-line bg-surface p-5"
          >
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-9 w-28" />
            <Skeleton lines={3} />
          </div>
        ))}
      </div>
    </div>
  );
}
