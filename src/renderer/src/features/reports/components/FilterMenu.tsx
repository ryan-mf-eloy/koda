import { Bot, Cpu, FolderGit2, ListFilter, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Agent, Model, UsageReport } from '@/domain';
import {
  Button,
  Menu,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
} from '@/design-system/primitives';
import { activeFilterCount, type ReportFilters } from '../lib/report-utils';
import { useReportsStore } from '../lib/reports-store';

export interface FilterMenuProps {
  agents: Agent[];
  models: Model[];
  report?: UsageReport;
}

const ALL = '__all';
const icon = (Icon: typeof Bot) => <Icon strokeWidth={1.75} className="size-4" />;

/** Agent / Model / Project filters as radio sub-menus. */
export function FilterMenu({ agents, models, report }: FilterMenuProps) {
  const { t } = useTranslation('reports');
  const filters = useReportsStore((s) => s.filters);
  const setFilter = useReportsStore((s) => s.setFilter);
  const clearFilters = useReportsStore((s) => s.clearFilters);
  const count = activeFilterCount(filters);

  const projects = (report?.byProject ?? []).map((row) => ({
    id: row.id,
    label: row.id === 'none' ? t('filters.noProject') : row.label,
  }));
  const groups: {
    key: keyof ReportFilters;
    label: string;
    icon: typeof Bot;
    options: { id: string; label: string }[];
  }[] = [
    {
      key: 'agentId',
      label: t('filters.agent'),
      icon: Bot,
      options: agents.slice(0, 7).map((a) => ({ id: a.id, label: a.name })),
    },
    {
      key: 'modelId',
      label: t('filters.model'),
      icon: Cpu,
      options: models.map((m) => ({ id: m.id, label: m.name })),
    },
    { key: 'projectId', label: t('filters.project'), icon: FolderGit2, options: projects },
  ];

  const single = groups
    .flatMap((g) => g.options.filter((o) => o.id === filters[g.key]))
    .map((o) => o.label);
  const label =
    count === 0 ? t('filters.label') : count === 1 ? single[0] : t('filters.count', { count });

  return (
    <Menu
      align="end"
      trigger={
        <Button
          size="sm"
          variant={count > 0 ? 'secondary' : 'ghost'}
          icon={icon(ListFilter)}
          className="max-w-44"
        >
          <span className="sr-only truncate @3xl/reports:not-sr-only">{label}</span>
        </Button>
      }
    >
      {groups.map((group) => (
        <MenuSub key={group.key} label={group.label} icon={icon(group.icon)}>
          <MenuRadioGroup
            value={filters[group.key] ?? ALL}
            onValueChange={(value) => setFilter(group.key, value === ALL ? undefined : value)}
          >
            <MenuRadioItem value={ALL}>{t('filters.all')}</MenuRadioItem>
            {group.options.map((option) => (
              <MenuRadioItem key={option.id} value={option.id}>
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuSub>
      ))}
      <MenuSeparator />
      <MenuItem icon={icon(X)} disabled={count === 0} onSelect={clearFilters}>
        {t('filters.clear')}
      </MenuItem>
    </Menu>
  );
}
