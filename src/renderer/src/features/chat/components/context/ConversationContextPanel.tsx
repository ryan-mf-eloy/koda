import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/design-system/primitives';
import type { AutoCompactSetting } from '@/domain';
import { COMPACT_KEEPS, formatTokenCount } from '../../lib/context-usage';
import { useChatStore } from '../../store/chat-store';
import { useChat } from '../chat-context';
import { ClearConversationDialog } from './ClearConversationDialog';
import { ContextUsagePanel } from './ContextUsagePanel';
import { useConversationContext } from './use-conversation-context';

export interface ConversationContextPanelProps {
  heading?: boolean;
  /** `summary` is the side-panel form: folded list, no controls (they live in the composer). */
  variant?: 'full' | 'summary';
  className?: string;
  /** Asks the host to confirm clearing (e.g. after closing a popover); otherwise a dialog opens here. */
  onRequestClear?: () => void;
}

/** `ContextUsagePanel` wired to the open conversation: live usage, compaction and clearing. */
export function ConversationContextPanel({
  heading,
  variant = 'full',
  className,
  onRequestClear,
}: ConversationContextPanelProps) {
  const { t, i18n } = useTranslation('chat');
  const { conversation } = useChat();
  const id = conversation.id;
  const usage = useConversationContext();
  const setAutoCompact = useChatStore((state) => state.setAutoCompact);
  const compactContext = useChatStore((state) => state.compactContext);
  const [confirmClear, setConfirmClear] = useState(false);
  if (!usage) return null;

  const compact = () => {
    const messages = usage.categories.find((c) => c.id === 'messages')?.tokens ?? 0;
    const kept = Math.round(messages * COMPACT_KEEPS);
    compactContext(id, kept);
    toast({
      title: t('context.compacted'),
      description: t('context.compactedDetail', {
        tokens: formatTokenCount(messages - kept, i18n.language),
      }),
      tone: 'success',
    });
  };

  return (
    <>
      <ContextUsagePanel
        usage={usage}
        heading={heading}
        variant={variant}
        className={className}
        {...(variant === 'full'
          ? {
              onAutoCompactChange: (value: AutoCompactSetting) => setAutoCompact(id, value),
              onCompact: compact,
              onClear: onRequestClear ?? (() => setConfirmClear(true)),
            }
          : {})}
      />
      {onRequestClear ? null : (
        <ClearConversationDialog open={confirmClear} onOpenChange={setConfirmClear} />
      )}
    </>
  );
}
