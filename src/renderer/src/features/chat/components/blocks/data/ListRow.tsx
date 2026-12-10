import { useId } from 'react';
import { Checkbox } from '@/design-system/primitives';
import type { ListItem } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { BlockActionButton } from '../shared/BlockActionButton';
import { BlockVisualView } from '../shared/BlockVisualView';

export interface ListRowProps {
  item: ListItem;
  /** Set on checklist rows. */
  checked?: boolean;
  onToggle: () => void;
}

/** One list row: checkbox or visual, title over one secondary line, meta, action on the right. */
export function ListRow({ item, checked, onToggle }: ListRowProps) {
  const id = useId();
  const checklist = checked !== undefined;
  const Text = checklist ? 'label' : 'span';
  return (
    <li className="flex min-h-12 items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors duration-(--duration-fast) hover:bg-hover">
      {checklist ? (
        <Checkbox id={id} checked={checked} onCheckedChange={onToggle} className="mx-1" />
      ) : item.visual ? (
        <BlockVisualView visual={item.visual} size={32} />
      ) : null}
      <Text
        htmlFor={checklist ? id : undefined}
        className={cn('flex min-w-0 flex-1 flex-col', checklist && 'cursor-pointer')}
      >
        <span
          className={cn(
            'truncate text-sm font-medium transition-colors duration-(--duration-fast)',
            checked ? 'text-fg-muted line-through' : 'text-fg',
          )}
        >
          {item.title}
        </span>
        {item.secondary ? (
          <span className="truncate text-xs text-fg-secondary">{item.secondary}</span>
        ) : null}
      </Text>
      {item.meta ? (
        <span className="shrink-0 text-xs text-fg-muted tabular">{item.meta}</span>
      ) : null}
      {item.action ? <BlockActionButton action={item.action} context={item.title} /> : null}
    </li>
  );
}
