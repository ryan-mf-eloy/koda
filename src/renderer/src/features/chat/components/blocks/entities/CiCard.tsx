import { GitBranch, Sparkles, Timer } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button, toast } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { formatDuration } from '@/shared/lib/format';
import { BlockCard } from '../BlockCard';
import { useBlocksT } from '../use-blocks-t';
import { CheckGlyph } from './CheckGlyph';
import { EntitySkeleton, EntityUnavailable } from './EntityState';
import { JobStrip } from './JobStrip';

const FIX_DELAY_MS = 900;

export interface CiCardProps {
  repoId: string;
  pipelineId: string;
}

/** Pipeline reference: status, workflow, branch, duration; the failing job with actions. */
export function CiCard({ repoId, pipelineId }: CiCardProps) {
  const { t } = useBlocksT();
  const navigate = useNavigate();
  const [fix, setFix] = useState<'idle' | 'asking' | 'asked'>('idle');
  const resource = useResource(
    () => services.code.pipeline(repoId, pipelineId),
    [repoId, pipelineId],
  );

  if (resource.status === 'loading') return <EntitySkeleton label={t('entity.loading')} />;
  const pipeline = resource.data;
  if (!pipeline) return <EntityUnavailable text={t('entity.ciUnavailable', { id: pipelineId })} />;

  const href = `/code/${pipeline.repoId}/pipelines/${pipeline.id}`;
  const jobs = pipeline.stages.flatMap((stage) => stage.jobs);
  const failing = jobs.find((job) => job.status === 'failure');

  const askBolt = () => {
    setFix('asking');
    window.setTimeout(() => {
      setFix('asked');
      toast({ title: t('ci.boltOnIt'), description: failing?.name, tone: 'success' });
    }, FIX_DELAY_MS);
  };

  return (
    <BlockCard narrow className="flex flex-col">
      <div className="flex items-start gap-3 p-3">
        <CheckGlyph status={pipeline.status} className="mt-0.5 size-4" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link to={href} className="flex min-w-0 items-baseline gap-2 rounded-xs hover:underline">
            <span className="shrink-0 text-sm font-medium text-fg">{pipeline.name}</span>
            <span className="truncate text-sm text-fg-secondary">{pipeline.commitMessage}</span>
          </Link>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
            <span className="flex items-center gap-1 font-mono">
              <GitBranch strokeWidth={1.75} className="size-3" aria-hidden />
              {pipeline.branch}
            </span>
            <span className="font-mono">{pipeline.commitSha.slice(0, 7)}</span>
            {pipeline.durationSeconds !== undefined ? (
              <span className="flex items-center gap-1 tabular">
                <Timer strokeWidth={1.75} className="size-3" aria-hidden />
                {formatDuration(pipeline.durationSeconds)}
              </span>
            ) : null}
            <span>{t(`ci.status.${pipeline.status}`)}</span>
          </p>
        </div>
      </div>
      <JobStrip jobs={jobs} />
      {failing ? (
        <div className="mx-3 mb-3 flex items-center gap-2 rounded-md border border-danger-line bg-danger-soft py-1.5 pr-1.5 pl-2.5">
          <CheckGlyph status="failure" />
          <p className="min-w-0 flex-1 truncate text-xs">
            <span className="font-medium text-fg">{failing.name}</span>
            <span className="text-fg-secondary">
              {' '}
              · {t('ci.jobFailed')}
              {failing.durationSeconds ? ` · ${formatDuration(failing.durationSeconds)}` : ''}
            </span>
          </p>
          <Button size="sm" variant="ghost" onClick={() => navigate(href)}>
            {t('ci.viewLog')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="bg-surface"
            icon={<Sparkles strokeWidth={1.75} />}
            loading={fix === 'asking'}
            disabled={fix === 'asked'}
            onClick={askBolt}
          >
            {fix === 'asked' ? t('ci.boltAsked') : t('ci.askBolt')}
          </Button>
        </div>
      ) : null}
    </BlockCard>
  );
}
