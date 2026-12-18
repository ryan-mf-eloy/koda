import { ArrowLeft, Ban, GitBranch, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { PipelineView as Pipeline } from '@/services/code';
import { Button, Timestamp } from '@/design-system/primitives';
import { formatDuration } from '@/shared/lib/format';
import { defaultJob, rerunIds, canRerun } from '../lib/pipeline';
import { useCommand, legacyEntityId } from '@/services';
import { projectInput, type Project } from '@/services/code';
import { ProjectSettings } from '../projects/ProjectSettings';
import { FixChecks } from '../shared/FixChecks';
import { CommandError } from '../shared/CommandError';
import { useAgents } from '../hooks/use-agents';
import { CheckGlyph } from '../shared/CheckGlyph';
import { HandoffAvatar } from '../shared/HandoffAvatar';
import { ExplainFailure, ActiveExplanation } from './ExplainFailure';
import { JobLogPanel } from './JobLogPanel';
import { PipelineGraph } from './PipelineGraph';
import { TriggerLabel } from './TriggerLabel';

export interface PipelineDetailProps {
  pipeline: Pipeline;
  repo: Project;
}

/** Run summary, actions, stage graph and the selected job's log. */
export function PipelineDetail({ pipeline, repo }: PipelineDetailProps) {
  const [settings, showSettings] = useState(false);
  // A forge can reuse the run id and original start time when only failed jobs are retried.
  const attemptJobs =
    pipeline.status === 'failure'
      ? pipeline.stages.flatMap((stage) => stage.jobs.map((job) => job.id)).sort()
      : null;
  const attempt = JSON.stringify([
    repo.id,
    pipeline.id,
    pipeline.attemptKey,
    pipeline.commitSha,
    pipeline.startedAt,
    attemptJobs,
  ]);
  return (
    <>
      <PipelineAttempt
        key={attempt}
        repo={repo}
        pipeline={pipeline}
        choose={() => showSettings(true)}
      />
      {settings && <ProjectSettings repoId={repo.id} onClose={() => showSettings(false)} />}
    </>
  );
}

function PipelineAttempt({ pipeline, repo, choose }: PipelineDetailProps & { choose: () => void }) {
  const { t } = useTranslation('code');
  const rerun = useCommand('code.rerunChecks');
  const cancel = useCommand('code.cancelPipeline');
  const explain = useCommand('code.explainFailure');
  const input = { ...projectInput(repo.id), pipelineId: pipeline.id };
  const [explanation, setExplanation] = useState<string>();
  const agents = useAgents();
  const agent = repo.ciAgentId ? agents.byId.get(legacyEntityId(repo.ciAgentId)) : undefined;
  const busy = rerun.state === 'pending' || cancel.state === 'pending';
  async function explainRun() {
    if (!repo.ciAgentId) {
      choose();
      return;
    }
    const result = await explain.run(input);
    if (result) setExplanation(result.explanationId);
  }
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
  const canExplain = pipeline.status === 'failure';
  const all = jobs.map(({ job }) => job);
  const github = repo.host === 'github';
  const rerunDisabled = busy || !canRerun(repo.host);
  function retry(failedOnly: boolean) {
    const ids = rerunIds(repo.host, pipeline.id, failedOnly ? failed : all);
    if (ids.length) void rerun.run({ ...projectInput(repo.id), ids, failedOnly });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-2 border-b border-line px-6 pt-4 pb-4">
        <Link
          to={`/code/${repo.id}/pipelines`}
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
              icon={<HandoffAvatar agent={agent} size={18} />}
              loading={explain.state === 'pending'}
              onClick={() => void explainRun()}
            >
              {!repo.ciAgentId
                ? t('pipelines.choose')
                : agent
                  ? t('pipelines.explain', { name: agent.name })
                  : t('pipelines.explainFailure')}
            </Button>
          ) : null}
          {active.length > 0 ? (
            <Button
              variant="secondary"
              icon={<Ban strokeWidth={1.75} />}
              disabled={busy}
              onClick={() => void cancel.run(input)}
            >
              {t('pipelines.cancel')}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            icon={<RotateCw strokeWidth={1.75} />}
            disabled={rerunDisabled || failed.length === 0 || (!github && failed.length > 1000)}
            onClick={() => retry(true)}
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
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={
              rerunDisabled || !!active.length || !jobs.length || (!github && jobs.length > 1000)
            }
            onClick={() => retry(false)}
          >
            {t('pipelines.rerunAll')}
          </Button>
          {failed.length > 0 && (
            <FixChecks
              repoId={repo.id}
              pipelineId={pipeline.id}
              checkIds={failed.map((job) => job.id)}
            />
          )}
          {pipeline.workflowUrl && (
            <a
              target="_blank"
              rel="noreferrer"
              href={pipeline.workflowUrl}
              className="text-sm text-info hover:underline"
            >
              {t('pipelines.workflow')}
            </a>
          )}
          {canExplain && pipeline.failureSummary && !explanation && !explaining && (
            <Button size="sm" variant="ghost" onClick={() => setExplaining(true)}>
              {t('pipelines.saved')}
            </Button>
          )}
        </div>
        <CommandError error={rerun.error ?? cancel.error ?? explain.error} />
        {explanation ? (
          <ActiveExplanation
            id={explanation}
            key={explanation}
            agentId={repo.ciAgentId}
            onClose={() => setExplanation(undefined)}
          />
        ) : explaining && pipeline.failureSummary ? (
          <ExplainFailure
            agentId={repo.ciAgentId}
            summary={pipeline.failureSummary}
            onClose={() => setExplaining(false)}
          />
        ) : null}
        {github && pipeline.stagesInferred && (
          <p className="text-xs text-fg-muted">{t('pipelines.inferred')}</p>
        )}
      </div>
      <PipelineGraph
        pipeline={pipeline}
        selectedJobId={selected?.job.id}
        onSelectJob={setSelectedId}
      />
      {selected ? (
        <JobLogPanel
          key={selected.job.id + selected.job.status}
          repoId={repo.id}
          github={github}
          busy={rerunDisabled}
          job={selected.job}
          stage={selected.stage}
          onRerun={() =>
            void rerun.run({ ...projectInput(repo.id), ids: [selected.job.id], failedOnly: false })
          }
        />
      ) : null}
    </div>
  );
}
