import { ArrowLeft, Ban, GitBranch, RotateCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Pipeline } from '@/domain';
import { Button, Timestamp } from '@/design-system/primitives';
import { formatDuration } from '@/shared/lib/format';
import { defaultJob, jobKey } from '../../lib/pipeline';
import { useReviewStore } from '../../store/review-store';
import { CheckGlyph } from '../shared/CheckGlyph';
import { ExplainFailure } from './ExplainFailure';
import { JobLogPanel } from './JobLogPanel';
import { PipelineGraph } from './PipelineGraph';
import { TriggerLabel } from './TriggerLabel';

export interface PipelineDetailProps {
  pipeline: Pipeline;
}

/** Run summary, actions, stage graph and the selected job's log. */
export function PipelineDetail({ pipeline }: PipelineDetailProps) {
  const { t } = useTranslation('code');
  const rerun = useReviewStore((s) => s.rerun);
  const cancel = useReviewStore((s) => s.cancel);
  const [selectedId, setSelectedId] = useState(() => defaultJob(pipeline)?.id);
  const [explaining, setExplaining] = useState(false);
  const jobs = pipeline.stages.flatMap((stage) =>
    stage.jobs.map((job) => ({ job, stage: stage.name })),
  );
  const selected = jobs.find(({ job }) => job.id === selectedId) ?? jobs[0];
  const failed = jobs.filter(({ job }) => job.status === 'failure').map(({ job }) => job);
  const active = jobs
    .filter(({ job }) => job.status === 'running' || job.status === 'queued')
    .map(({ job }) => job);
  const canExplain = !!pipeline.failureSummary && pipeline.status === 'failure';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-2 border-b border-line px-6 pt-4 pb-4">
        <Link
          to={`/code/${pipeline.repoId}/pipelines`}
          className="inline-flex w-fit items-center gap-1 text-xs text-fg-muted hover:text-fg"
        >
          <ArrowLeft strokeWidth={1.75} className="size-3.5" />
          {t('pipelines.back')}
        </Link>
        <div className="flex items-center gap-2.5">
          <CheckGlyph status={pipeline.status} size={18} />
          <h2 className="min-w-0 truncate text-xl font-medium text-fg">{pipeline.commitMessage}</h2>
          <span className="flex-1" />
          {canExplain ? (
            <Button
              variant="ghost"
              className="text-ai hover:text-ai"
              icon={<Sparkles strokeWidth={1.75} />}
              onClick={() => setExplaining(true)}
            >
              {t('pipelines.explain')}
            </Button>
          ) : null}
          {active.length > 0 ? (
            <Button
              variant="secondary"
              icon={<Ban strokeWidth={1.75} />}
              onClick={() => cancel(active.map(jobKey))}
            >
              {t('pipelines.cancel')}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            icon={<RotateCw strokeWidth={1.75} />}
            disabled={failed.length === 0}
            onClick={() => rerun(failed.map(jobKey))}
          >
            {t('pipelines.rerunFailed')}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
          <span className="font-medium text-fg-secondary">{pipeline.name}</span>
          <span className="font-mono">{pipeline.commitSha}</span>
          <span className="inline-flex items-center gap-1 font-mono">
            <GitBranch strokeWidth={1.75} className="size-3.5" />
            {pipeline.branch}
          </span>
          <TriggerLabel trigger={pipeline.trigger} />
          <span>
            {t('pipelines.started')} <Timestamp date={pipeline.startedAt} />
          </span>
          {pipeline.durationSeconds ? (
            <span className="tabular">{formatDuration(pipeline.durationSeconds)}</span>
          ) : null}
        </div>
        {explaining && pipeline.failureSummary ? (
          <div className="mt-2">
            <ExplainFailure
              summary={pipeline.failureSummary}
              onClose={() => setExplaining(false)}
            />
          </div>
        ) : null}
      </div>
      <PipelineGraph
        pipeline={pipeline}
        selectedJobId={selected?.job.id}
        onSelectJob={setSelectedId}
      />
      {selected ? (
        <JobLogPanel
          key={selected.job.id}
          job={selected.job}
          stage={selected.stage}
          canExplain={canExplain && selected.job.status === 'failure' && !explaining}
          onExplain={() => setExplaining(true)}
          onRerun={() => rerun([jobKey(selected.job)])}
        />
      ) : null}
    </div>
  );
}
