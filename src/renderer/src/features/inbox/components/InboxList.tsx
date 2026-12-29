import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/design-system/primitives';
import { ListEnd } from '@/features/tasks';
import type { Agent } from '@/domain';
import type { PagedQueryResult } from '@/services';
import type { InboxEntry } from '../lib/inbox-view';
import { InboxRow } from './InboxRow';

export interface InboxListProps {
  items: InboxEntry[];
  list: PagedQueryResult<unknown>;
  agents: Map<string, Agent>;
  selectedId?: string;
  onSelect: (item: InboxEntry) => void;
  onToggleRead: (item: InboxEntry) => void;
  onSnooze: (item: InboxEntry) => void;
  onOpen: (item: InboxEntry) => void;
}

/** Scrolling list of rows, with an "Earlier" divider before the read ones. */
export function InboxList({
  items,
  list,
  agents,
  selectedId,
  onSelect,
  onToggleRead,
  onSnooze,
  onOpen,
}: InboxListProps) {
  const { t } = useTranslation('inbox');
  const earlierId = useId();
  const split = items.findIndex((item) => item.read);
  // Unread rows first, then an "Earlier" group for the read ones.
  const groups = split > 0 ? [items.slice(0, split), items.slice(split)] : [items];
  const row = (item: InboxEntry) => (
    <InboxRow
      key={item.id}
      item={item}
      agent={item.agentId ? agents.get(item.agentId) : undefined}
      selected={item.id === selectedId}
      onSelect={() => onSelect(item)}
      onToggleRead={() => onToggleRead(item)}
      onSnooze={() => onSnooze(item)}
      onOpen={() => onOpen(item)}
    />
  );
  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col p-2">
        <ul aria-label={t('title')} className="flex flex-col">
          {groups[0]?.map(row)}
        </ul>
        {groups[1] ? (
          <>
            <h2 id={earlierId} className="px-4 pt-4 pb-1.5 text-2xs font-medium text-fg-muted">
              {t('earlier')}
            </h2>
            <ul aria-labelledby={earlierId} className="flex flex-col">
              {groups[1].map(row)}
            </ul>
          </>
        ) : null}
        <ListEnd lists={[list]} />
      </div>
    </ScrollArea>
  );
}
