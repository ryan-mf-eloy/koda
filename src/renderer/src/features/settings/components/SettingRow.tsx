import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { InfoTip } from '@/design-system/primitives';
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
  /** What the reader must see: a state, a cost or a risk. Takes the place of the translated text. */
  description?: ReactNode;
  /** Keep the translated description in sight instead of behind the mark. */
  explain?: boolean;
  /** Id of the control, so the label targets it. */
  htmlFor?: string;
  className?: string;
}

/**
 * Label on the left, control on the right (stacked when narrow), min 44px. The description sits
 * behind the mark after the label; a search shows it, because it may hold the words that matched.
 */
export function SettingRow({
  id,
  children,
  below,
  description,
  explain = false,
  htmlFor,
  className,
}: SettingRowProps) {
  const { t } = useTranslation('settings');
  const search = useSettingsSearch();
  if (!isRowVisible(search, id)) return null;
  const label = t(`rows.${id}.label`);
  const shown = explain || search.matches !== null;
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
            {!description && !shown ? <InfoTip>{text}</InfoTip> : null}
            <SavedTick rowId={id} />
          </div>
          {description ??
            (text && shown ? (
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
