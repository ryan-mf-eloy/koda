import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/design-system/primitives';
import type { Agent, InboxItem } from '@/domain';
import { InboxRow } from './InboxRow';

export interface InboxListProps {
  items: InboxItem[];
  agents: Map<string, Agent>;
  selectedId?: string;
  onSelect: (item: InboxItem) => void;
  onToggleRead: (item: InboxItem) => void;
  onSnooze: (item: InboxItem) => void;
  onOpen: (item: InboxItem) => void;
}

/** Scrolling list of rows, with an "Earlier" divider before the read ones. */
export function InboxList({
  items,
  agents,
  selectedId,
  onSelect,
  onToggleRead,
  onSnooze,
  onOpen,
}: InboxListProps) {
  const { t } = useTranslation('inbox');
  const firstRead = items.findIndex((item) => item.read);
  return (
    <ScrollArea className="min-h-0 flex-1">
      <ul aria-label={t('title')} className="flex flex-col p-2">
        {items.map((item, index) => (
          <Fragment key={item.id}>
            {index === firstRead && index > 0 ? (
              <li
                role="presentation"
                className="px-4 pt-4 pb-1.5 text-2xs font-medium text-fg-muted"
              >
                {t('earlier')}
              </li>
            ) : null}
            <InboxRow
              item={item}
              agent={item.agentId ? agents.get(item.agentId) : undefined}
              selected={item.id === selectedId}
              onSelect={() => onSelect(item)}
              onToggleRead={() => onToggleRead(item)}
              onSnooze={() => onSnooze(item)}
              onOpen={() => onOpen(item)}
            />
          </Fragment>
        ))}
      </ul>
    </ScrollArea>
  );
}
