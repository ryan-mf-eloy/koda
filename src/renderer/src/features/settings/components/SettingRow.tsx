import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { isRowVisible, useSettingsSearch } from '../lib/search-context';
import { Highlight } from './Highlight';
import { SavedTick } from './SavedTick';

export interface SettingRowProps {
  /** Row id from the settings index; texts are `rows.<id>.label` / `.description`. */
  id: string;
  /** The control on the right. */
  children?: ReactNode;
  /** Content under the label (previews, extra details), full width. */
  below?: ReactNode;
  /** Replace the translated description. */
  description?: ReactNode;
  /** Id of the control, so the label targets it. */
  htmlFor?: string;
  className?: string;
}

/** Label + description on the left, control on the right (stacked when narrow), min 44px. */
export function SettingRow({
  id,
  children,
  below,
  description,
  htmlFor,
  className,
}: SettingRowProps) {
  const { t } = useTranslation('settings');
  const search = useSettingsSearch();
  if (!isRowVisible(search, id)) return null;
  const label = t(`rows.${id}.label`);
  const text = t(`rows.${id}.description`, { defaultValue: '' });

  return (
    <div className={cn('@container flex flex-col gap-3 py-3', className)} data-setting={id}>
      {/* Stacks the control under the label when the column is narrow. */}
      <div className="flex min-h-control-md flex-col items-start gap-2 @md:flex-row @md:items-center @md:gap-6">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2">
            {htmlFor ? (
              <label htmlFor={htmlFor} className="text-sm text-fg">
                <Highlight text={label} query={search.query} />
              </label>
            ) : (
              <span className="text-sm text-fg">
                <Highlight text={label} query={search.query} />
              </span>
            )}
            <SavedTick rowId={id} />
          </div>
          {description ??
            (text ? (
              <p className="text-xs text-fg-muted">
                <Highlight text={text} query={search.query} />
              </p>
            ) : null)}
        </div>
        {children ? (
          <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{children}</div>
        ) : null}
      </div>
      {below}
    </div>
  );
}
