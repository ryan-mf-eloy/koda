import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Popover } from '@/design-system/primitives';
import { formatTokenCount, summarizeContext } from '../../lib/context-usage';
import { ClearConversationDialog } from './ClearConversationDialog';
import { ContextTrigger } from './ContextTrigger';
import { ConversationContextPanel } from './ConversationContextPanel';
import { useConversationContext } from './use-conversation-context';

/** Composer control: a small ring with the share used; click opens the full breakdown. */
export function ContextUsageButton() {
  const { t, i18n } = useTranslation('chat');
  const usage = useConversationContext();
  const summary = useMemo(() => (usage ? summarizeContext(usage) : undefined), [usage]);
  const [open, setOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  if (!summary) return null;

  const values = {
    percent: `${summary.usedPercent}%`,
    used: formatTokenCount(summary.used, i18n.language),
    total: formatTokenCount(summary.limit, i18n.language),
  };

  return (
    <>
      <Popover
        open={open}
        onOpenChange={setOpen}
        side="top"
        align="end"
        sideOffset={8}
        className="max-h-(--radix-popover-content-available-height) w-92 overflow-y-auto overscroll-contain p-4"
        trigger={
          <ContextTrigger
            ratio={summary.ratio}
            percent={summary.usedPercent}
            open={open}
            aria-label={t('composer.context', values)}
            tooltip={t('composer.contextTooltip', values)}
          />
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
