import {
  CalendarDays,
  Code2,
  Database,
  KanbanSquare,
  LayoutGrid,
  MessagesSquare,
  PenTool,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { categories, type CategoryFilter } from '../lib/filter';

const icons: Record<CategoryFilter, LucideIcon> = {
  all: LayoutGrid,
  code: Code2,
  communication: MessagesSquare,
  productivity: CalendarDays,
  project: KanbanSquare,
  data: Database,
  design: PenTool,
};

export interface CategoryRailProps {
  value: CategoryFilter;
  onValueChange: (value: CategoryFilter) => void;
  counts: Record<CategoryFilter, number>;
}

/** 180px category list on the left of the catalog. */
export function CategoryRail({ value, onValueChange, counts }: CategoryRailProps) {
  const { t } = useTranslation('integrations');
  return (
    <nav
      aria-label={t('categoriesLabel')}
      className="flex w-45 shrink-0 flex-col gap-0.5 border-r border-line px-2 py-4"
    >
      <p className="px-2 pb-1.5 text-2xs font-medium text-fg-muted">{t('categoriesLabel')}</p>
      {categories.map((category) => {
        const Icon = icons[category];
        const selected = category === value;
        const count = counts[category];
        return (
          <button
            key={category}
            type="button"
            aria-current={selected ? 'true' : undefined}
            onClick={() => onValueChange(category)}
            className={cn(
              'flex h-row items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-(--duration-fast)',
              selected ? 'bg-selected text-fg' : 'text-fg-secondary hover:bg-hover hover:text-fg',
              count === 0 && !selected && 'text-fg-muted',
            )}
          >
            <Icon strokeWidth={1.75} className="size-4 shrink-0 text-fg-muted" />
            <span className="min-w-0 flex-1 truncate" title={t(`categories.${category}`)}>
              {category === 'project' ? t('railLabels.project') : t(`categories.${category}`)}
            </span>
            <span className="text-xs text-fg-muted tabular">{count}</span>
          </button>
        );
      })}
    </nav>
  );
}
