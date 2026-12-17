import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { HomePipeline as Pipeline } from '../lib/summary';
import { pipelineHref } from '@/services/code';
import { StatusGlyph, type AgentStatus } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { formatRelative } from '@/shared/lib/format';
import { rowLink } from '../lib/styles';

export interface PipelineRowProps {
  pipeline: Pipeline;
  now: Date;
}

const glyph: Record<Pipeline['status'], AgentStatus> = {
  success: 'done',
  failure: 'failed',
  running: 'working',
  queued: 'queued',
  skipped: 'idle',
  cancelled: 'idle',
};

const stateText: Partial<Record<Pipeline['status'], string>> = {
  failure: 'text-danger',
  running: 'text-fg-secondary',
  success: 'text-fg-secondary',
};

/** `✕ Hoist loadPlans out of render   feature/checkout-flow-v2  CI · Failed  48m`. Opens the run. */
export function PipelineRow({ pipeline, now }: PipelineRowProps) {
  const { t, i18n } = useTranslation('home');
  return (
    <Link to={pipelineHref(pipeline.repoId, pipeline.id)} className={rowLink}>
      <StatusGlyph status={glyph[pipeline.status]} size={14} />
      <span className="min-w-0 flex-1 truncate text-fg">{pipeline.commitMessage}</span>
      <span className="hidden max-w-44 shrink truncate font-mono text-[11px] text-fg-muted @lg/work:inline">
        {pipeline.branch}
      </span>
      <span className={cn('shrink-0 text-xs', stateText[pipeline.status] ?? 'text-fg-muted')}>
        {pipeline.name} · {t(`git.ci.${pipeline.status}`)}
      </span>
      <span className="shrink-0 text-xs text-fg-muted tabular">
        {formatRelative(pipeline.startedAt, now, i18n.language)}
      </span>
    </Link>
  );
}
