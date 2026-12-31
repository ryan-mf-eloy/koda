import { GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { pipelineHref } from '@/services/code';
import type { PipelineView as Pipeline } from '@/services/code';
import { Timestamp } from '@/design-system/primitives';
import { formatDuration } from '@/shared/lib/format';
import { CheckGlyph } from '../shared/CheckGlyph';
import { TriggerLabel } from './TriggerLabel';

export interface PipelineRowProps {
  pipeline: Pipeline;
}

/** Status, workflow, commit, branch, trigger, duration and start time. */
export function PipelineRow({ pipeline }: PipelineRowProps) {
  const { t } = useTranslation('code');
  return (
    <Link
      to={pipelineHref(pipeline.repoId, pipeline.id)}
      className="grid grid-cols-[1rem_minmax(0,1fr)_minmax(0,12rem)_7rem_5rem_3rem] items-center gap-x-4 border-b border-line px-6 py-2.5 transition-colors duration-(--duration-fast) hover:bg-hover"
    >
      <CheckGlyph status={pipeline.status} size={15} />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-sm font-medium text-fg">{pipeline.name}</span>
          <span className="truncate text-sm text-fg-secondary">{pipeline.commitMessage}</span>
        </span>
        <span className="font-mono text-xs text-fg-muted">{pipeline.commitSha.slice(0, 7)}</span>
      </span>
      <span className="flex min-w-0 items-center gap-1 font-mono text-xs text-fg-muted">
        <GitBranch strokeWidth={1.75} className="size-3.5 shrink-0" />
        <span className="truncate">{pipeline.branch}</span>
      </span>
      <TriggerLabel trigger={pipeline.trigger} />
      <span className="text-right font-mono text-xs text-fg-muted tabular">
        {pipeline.durationSeconds
          ? formatDuration(pipeline.durationSeconds)
          : t(`checkStatus.${pipeline.status}`)}
      </span>
      <Timestamp date={pipeline.startedAt} className="text-right text-xs text-fg-muted tabular" />
    </Link>
  );
}
