import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useDates } from '@/shared/preferences';
import type { Message } from '@/domain';
import { clockNow } from '@/shared/live';
import { groupMessages } from '../model';
import { DaySeparator } from './DaySeparator';
import { HistoryFold } from './HistoryFold';
import { MessageGroup } from './MessageGroup';

interface TranscriptRowsProps {
  messages: Message[];
  streamingId?: string;
  hasEarlier?: boolean;
  expanded?: boolean;
}

export function TranscriptRows({
  messages,
  streamingId,
  hasEarlier,
  expanded,
}: TranscriptRowsProps) {
  const { t } = useTranslation('chat');
  const dates = useDates();
  const items = useMemo(
    () => groupMessages(messages, new Date(clockNow()), !expanded, dates),
    [messages, expanded, dates],
  );
  return items.map((item, index) => {
    if (item.kind === 'day') return <DaySeparator key={item.key} item={item} />;
    if (item.kind === 'group')
      return <MessageGroup key={item.key} item={item} streamingId={streamingId} />;
    return (
      <HistoryFold
        key={item.key}
        label={t(hasEarlier && index === 0 ? 'transcript.rewoundPartial' : 'transcript.rewound', {
          count: item.messages.length,
        })}
        messageIds={item.messages.map((message) => message.id).join(' ')}
      >
        <TranscriptRows messages={item.messages} expanded />
      </HistoryFold>
    );
  });
}
