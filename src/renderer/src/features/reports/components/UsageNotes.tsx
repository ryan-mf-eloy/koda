import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import type { Usage } from '@/services';

export interface UsageNotesProps {
  usage: Pick<Usage, 'unpricedRequests' | 'estimatedRequests' | 'cliTurns'>;
  className?: string;
}

/** What the numbers beside it leave out or count another way (L21 §9). */
export function UsageNotes({ usage, className }: UsageNotesProps) {
  const { t } = useTranslation('reports');
  const notes = (
    [
      ['unpriced', usage.unpricedRequests],
      ['estimated', usage.estimatedRequests],
      ['cliTurns', usage.cliTurns],
    ] as const
  ).filter(([, count]) => count > 0);
  if (notes.length === 0) return null;
  return (
    <ul className={cn('flex flex-col gap-0.5 text-xs text-fg-muted tabular', className)}>
      {notes.map(([key, count]) => (
        <li key={key}>{t(`notes.${key}`, { count })}</li>
      ))}
    </ul>
  );
}
