import { useTranslation } from 'react-i18next';
import type { Artifact } from '@/domain';
import { Checkbox } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { formatBytes } from '@/shared/lib/format';
import { formatArtifactDate } from '../lib/artifacts';
import type { ArtifactActions } from './artifact-actions';
import { ArtifactMenu } from './ArtifactMenu';
import { ArtifactThumbnail } from './ArtifactThumbnail';
import { useFormatLabel } from './use-format-label';

export interface ArtifactRowProps extends ArtifactActions {
  artifact: Artifact;
  selected: boolean;
  onSelectedChange: (selected: boolean) => void;
}

/** List item: checkbox, small thumbnail, name over summary, "format · size · date" on the right. */
export function ArtifactRow({
  artifact,
  selected,
  onSelectedChange,
  ...actions
}: ArtifactRowProps) {
  const { t, i18n } = useTranslation('agents');
  const format = useFormatLabel();
  return (
    <li
      className={cn(
        'group relative flex min-h-14 items-center gap-3 px-3 py-2',
        selected ? 'bg-selected' : 'hover:bg-hover',
      )}
    >
      <Checkbox
        checked={selected}
        onCheckedChange={(value) => onSelectedChange(value === true)}
        aria-label={t('artifacts.select', { name: artifact.title })}
      />
      <button
        type="button"
        onClick={() => actions.onOpen?.(artifact)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <ArtifactThumbnail artifact={artifact} className="h-9 w-12 shrink-0 rounded-md" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium text-fg">{artifact.title}</span>
          <span className="truncate text-xs text-fg-secondary">{artifact.summary}</span>
        </span>
        <span className="hidden shrink-0 text-xs text-fg-muted tabular sm:block">
          {format(artifact)} · {formatBytes(artifact.sizeBytes)} ·{' '}
          {formatArtifactDate(artifact.updatedAt, new Date(), i18n.language)}
        </span>
      </button>
      <ArtifactMenu
        artifact={artifact}
        {...actions}
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
      />
    </li>
  );
}
