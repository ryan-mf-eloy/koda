import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Pipeline } from '@/domain';
import { StatusGlyph, type AgentStatus } from '@/design-system/primitives';
import { formatRelative } from '@/shared/lib/format';
import { rowLink } from '../lib/styles';

export interface PipelineLinkProps {
  pipeline: Pipeline;
}

const glyph: Record<Pipeline['status'], AgentStatus> = {
  success: 'done',
  failure: 'failed',
  running: 'working',
  queued: 'queued',
  skipped: 'idle',
  cancelled: 'idle',
};

/** `◐ CI running · Split address step out of CheckoutForm  3m`. Opens the run. */
export function PipelineLink({ pipeline }: PipelineLinkProps) {
  const { t, i18n } = useTranslation('home');
  const state = t(`git.ci.${pipeline.status}`);
  return (
    <Link to={`/code/${pipeline.repoId}/pipelines/${pipeline.id}`} className={rowLink}>
      <StatusGlyph status={glyph[pipeline.status]} size={16} />
      <span className="shrink-0 text-fg">{state}</span>
      <span className="min-w-0 flex-1 truncate text-fg-muted">{pipeline.commitMessage}</span>
      <span className="shrink-0 text-xs text-fg-muted tabular">
        {formatRelative(pipeline.startedAt, new Date(), i18n.language)}
      </span>
    </Link>
  );
}
