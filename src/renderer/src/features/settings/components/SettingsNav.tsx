import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchInput } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { settingsSections, type SettingsSectionId } from '../lib/settings-index';
import { sectionIcons } from './section-icons';

export interface SettingsNavProps {
  active: SettingsSectionId;
  onSelect: (section: SettingsSectionId) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** Matches per section while searching. */
  counts: Partial<Record<SettingsSectionId, number>> | null;
  searchRef?: Ref<HTMLInputElement>;
}

/** Left column: search plus the list of sections. */
export function SettingsNav({
  active,
  onSelect,
  query,
  onQueryChange,
  counts,
  searchRef,
}: SettingsNavProps) {
  const { t } = useTranslation('settings');

  return (
    <nav
      aria-label={t('title')}
      className="flex w-55 shrink-0 flex-col gap-3 border-r border-line p-3"
    >
      <SearchInput
        ref={searchRef}
        value={query}
        onValueChange={onQueryChange}
        placeholder={t('search.placeholder')}
        aria-label={t('search.placeholder')}
        clearLabel={t('common:actions.clear')}
        kbd={['mod', 'F']}
      />
      <ul className="flex flex-col gap-px">
        {settingsSections.map((section) => {
          const Icon = sectionIcons[section];
          const count = counts?.[section] ?? 0;
          const dimmed = counts !== null && count === 0;
          const current = counts === null && section === active;
          return (
            <li key={section}>
              <button
                type="button"
                aria-current={current ? 'page' : undefined}
                onClick={() => onSelect(section)}
                className={cn(
                  'flex h-row w-full items-center gap-2.5 rounded-md px-2 text-sm transition-colors duration-(--duration-fast)',
                  current
                    ? 'bg-selected text-fg'
                    : 'text-fg-secondary hover:bg-hover hover:text-fg',
                  dimmed && 'text-fg-faint',
                )}
              >
                <Icon strokeWidth={1.75} className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-left">
                  {t(`sections.${section}`)}
                </span>
                {counts !== null && count > 0 ? (
                  <span className="text-xs text-fg-muted tabular">{count}</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
