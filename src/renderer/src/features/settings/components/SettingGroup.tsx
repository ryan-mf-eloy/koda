import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { isGroupVisible, useSettingsSearch } from '../lib/search-context';

export interface SettingGroupProps {
  /** Group id from the settings index; the title is `groups.<id>`. */
  id: string;
  /** Optional line under the title. */
  description?: ReactNode;
  /** Danger zone styling. */
  tone?: 'default' | 'danger';
  children: ReactNode;
  className?: string;
}

/** Titled card of setting rows, separated by hairlines. Hidden when search matches none of them. */
export function SettingGroup({
  id,
  description,
  tone = 'default',
  children,
  className,
}: SettingGroupProps) {
  const { t } = useTranslation('settings');
  const search = useSettingsSearch();
  if (!isGroupVisible(search, id)) return null;

  return (
    <section
      className={cn('flex flex-col gap-2', className)}
      aria-labelledby={`settings-group-${id}`}
    >
      <div className="flex flex-col gap-0.5 px-1">
        <h3
          id={`settings-group-${id}`}
          className={cn('text-xs font-medium text-fg-muted', tone === 'danger' && 'text-danger')}
        >
          {t(`groups.${id}`)}
        </h3>
        {description ? <p className="text-xs text-fg-muted">{description}</p> : null}
      </div>
      <div
        className={cn(
          'flex flex-col rounded-lg border border-line bg-surface px-4 [&>*+*]:border-t [&>*+*]:border-line',
          tone === 'danger' && 'border-danger-line',
        )}
      >
        {children}
      </div>
    </section>
  );
}
