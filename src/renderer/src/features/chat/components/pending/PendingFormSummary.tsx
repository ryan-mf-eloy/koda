import { ClipboardList } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { PendingBlock } from '../model';

export interface PendingFormSummaryProps {
  block: Extract<PendingBlock, { type: 'form' }>;
  onOpen: () => void;
}

/** One-line stand-in for a form in the pending card, until you choose to fill it in. */
export function PendingFormSummary({ block, onOpen }: PendingFormSummaryProps) {
  const { t } = useTranslation('chat');
  return (
    <div className="flex items-center gap-3 rounded-lg border border-warning-line bg-surface py-2.5 pr-2.5 pl-3.5">
      <ClipboardList strokeWidth={1.75} className="size-4 shrink-0 text-warning" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-fg">{block.title}</span>
        {block.description ? (
          <span className="truncate text-xs text-fg-muted">{block.description}</span>
        ) : null}
      </div>
      <Button variant="primary" size="md" onClick={onOpen}>
        {t('pending.fillIn', { count: block.fields.length })}
      </Button>
    </div>
  );
}
