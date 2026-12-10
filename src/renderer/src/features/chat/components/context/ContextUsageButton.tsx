import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover, RingProgress } from '@/design-system/primitives';
import { formatTokenCount, summarizeContext } from '../../lib/context-usage';
import { ClearConversationDialog } from './ClearConversationDialog';
import { ConversationContextPanel } from './ConversationContextPanel';
import { useConversationContext } from './use-conversation-context';

/** Composer control: a small ring with the share used; opens the full breakdown. */
export function ContextUsageButton() {
  const { t, i18n } = useTranslation('chat');
  const usage = useConversationContext();
  const summary = useMemo(() => (usage ? summarizeContext(usage) : undefined), [usage]);
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  if (!summary) return null;

  const label = t('composer.context', {
    percent: `${summary.usedPercent}%`,
    used: formatTokenCount(summary.used, i18n.language),
    total: formatTokenCount(summary.limit, i18n.language),
  });

  return (
    <>
      <Popover
        open={open}
        onOpenChange={setOpen}
        side="top"
        align="end"
        sideOffset={8}
        className="max-h-(--radix-popover-content-available-height) w-85 overflow-y-auto p-4"
        trigger={
          <button
            type="button"
            aria-label={label}
            className="flex h-control-md items-center gap-1.5 rounded-md px-2 text-xs text-fg-muted tabular transition-colors duration-(--duration-fast) hover:bg-hover hover:text-fg-secondary data-[state=open]:bg-hover data-[state=open]:text-fg-secondary"
          >
            <RingProgress value={summary.ratio} size={14} strokeWidth={2} />
            {summary.usedPercent}%
          </button>
        }
      >
        <ConversationContextPanel
          onRequestClear={() => {
            setOpen(false);
            setConfirmClear(true);
          }}
        />
      </Popover>
      <ClearConversationDialog open={confirmClear} onOpenChange={setConfirmClear} />
    </>
  );
}
