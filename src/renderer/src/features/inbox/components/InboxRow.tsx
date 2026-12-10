import { AgentAvatar, type AvatarAgent } from '@/design-system/mascots';
import { Timestamp } from '@/design-system/primitives';
import type { InboxItem } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from 'react-i18next';
import { KindGlyph } from './KindGlyph';
import { RowActions } from './RowActions';

export interface InboxRowProps {
  item: InboxItem;
  agent?: AvatarAgent;
  selected: boolean;
  onSelect: () => void;
  onToggleRead: () => void;
  onSnooze: () => void;
  onOpen: () => void;
}

/** 56px row: kind glyph, agent, title (bold when unread), one-line body, time; actions on hover. */
export function InboxRow({
  item,
  agent,
  selected,
  onSelect,
  onToggleRead,
  onSnooze,
  onOpen,
}: InboxRowProps) {
  const { t } = useTranslation('inbox');
  return (
    <li className="group relative" data-inbox-id={item.id}>
      <button
        type="button"
        data-inbox-row
        onClick={onSelect}
        onDoubleClick={onOpen}
        aria-current={selected || undefined}
        className={cn(
          'flex h-14 w-full items-center gap-3 rounded-md pr-3 pl-4 text-left transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-line-strong',
          selected ? 'bg-selected' : 'hover:bg-hover',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'absolute left-1.5 size-1.5 rounded-full bg-info transition-opacity',
            item.read ? 'opacity-0' : 'opacity-100',
          )}
        />
        <KindGlyph kind={item.kind} label={t(`kinds.${item.kind}`)} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            {agent ? (
              <AgentAvatar agent={agent} size="xs" animated={false} showStatus={false} />
            ) : null}
            <span
              className={cn(
                'truncate text-sm',
                item.read ? 'text-fg-secondary' : 'font-semibold text-fg',
              )}
            >
              {item.title}
            </span>
          </span>
          <span className="truncate text-xs text-fg-muted">{item.body}</span>
        </span>
        <Timestamp
          date={item.at}
          className="shrink-0 self-start pt-2 text-xs text-fg-muted group-focus-within:invisible group-hover:invisible"
        />
      </button>
      <RowActions
        item={item}
        onToggleRead={onToggleRead}
        onSnooze={onSnooze}
        onOpen={onOpen}
        className={cn(
          'absolute top-1.5 right-1.5 hidden rounded-md p-0.5 shadow-sm group-focus-within:flex group-hover:flex',
          selected ? 'bg-raised' : 'bg-overlay',
        )}
      />
    </li>
  );
}
