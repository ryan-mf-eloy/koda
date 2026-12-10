import { useTranslation } from 'react-i18next';
import type { Artifact } from '@/domain';
import { Checkbox } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { formatBytes } from '@/shared/lib/format';
import { formatArtifactDate } from '../lib/artifacts';
import type { ArtifactActions } from './artifact-actions';
import { ArtifactMenu } from './ArtifactMenu';
import { ArtifactThumbnail } from './ArtifactThumbnail';
import { ArtifactTypeIcon } from './ArtifactTypeIcon';
import { useFormatLabel } from './use-format-label';

export interface ArtifactTileProps extends ArtifactActions {
  artifact: Artifact;
  selected: boolean;
  /** Some item is selected: checkboxes stay visible. */
  selecting: boolean;
  onSelectedChange: (selected: boolean) => void;
}

/** Grid item: a thumbnail that looks like the file, then name and "format · size · date". */
export function ArtifactTile({
  artifact,
  selected,
  selecting,
  onSelectedChange,
  ...actions
}: ArtifactTileProps) {
  const { t, i18n } = useTranslation('agents');
  const format = useFormatLabel();
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => actions.onOpen?.(artifact)}
        className="flex w-full flex-col gap-2.5 rounded-xl text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArtifactThumbnail
          artifact={artifact}
          className={cn(
            'aspect-[4/3] w-full transition-colors duration-(--duration-fast) group-hover:border-line-strong',
            selected && 'border-accent group-hover:border-accent',
          )}
        />
        <span className="flex min-w-0 items-start gap-2 px-0.5">
          <ArtifactTypeIcon artifact={artifact} className="mt-0.5 text-fg-muted" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-sm font-medium text-fg">{artifact.title}</span>
            <span className="truncate text-xs text-fg-muted tabular">
              {format(artifact)} · {formatBytes(artifact.sizeBytes)} ·{' '}
              {formatArtifactDate(artifact.updatedAt, new Date(), i18n.language)}
            </span>
          </span>
        </span>
      </button>
      <Checkbox
        checked={selected}
        onCheckedChange={(value) => onSelectedChange(value === true)}
        aria-label={t('artifacts.select', { name: artifact.title })}
        className={cn(
          'absolute top-2 left-2 size-5 transition-opacity',
          !selected && !selecting && 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
        )}
      />
      <ArtifactMenu
        artifact={artifact}
        {...actions}
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
      />
    </li>
  );
}
