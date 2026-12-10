import type { Check, Pipeline, PipelineJob } from '@/domain';

/** Store key for a job's status override. */
export const jobKey = (job: PipelineJob) => `job:${job.id}`;

/** Applies status overrides (re-runs, cancels) to every job of a pipeline. */
export function applyJobStatuses(
  pipeline: Pipeline,
  statuses: Record<string, Check['status']>,
): Pipeline {
  let changed = false;
  const stages = pipeline.stages.map((stage) => ({
    ...stage,
    jobs: stage.jobs.map((job) => {
      const status = statuses[jobKey(job)];
      if (!status || status === job.status) return job;
      changed = true;
      return { ...job, status };
    }),
  }));
  return changed
    ? { ...pipeline, stages, status: rollUp(stages.flatMap((s) => s.jobs)) }
    : pipeline;
}

/** Overall status of a set of jobs: running beats failure beats cancelled beats success; all skipped is skipped. */
export function rollUp(jobs: PipelineJob[]): Check['status'] {
  const has = (status: Check['status']) => jobs.some((job) => job.status === status);
  if (has('running')) return 'running';
  if (has('failure')) return 'failure';
  if (has('cancelled')) return 'cancelled';
  if (jobs.length > 0 && jobs.every((job) => job.status === 'queued')) return 'queued';
  if (has('queued')) return 'running';
  if (jobs.length > 0 && jobs.every((job) => job.status === 'skipped')) return 'skipped';
  return 'success';
}

/** The job to show first: the failing one, else the running one, else the last that ran. */
export function defaultJob(pipeline: Pipeline): PipelineJob | undefined {
  const jobs = pipeline.stages.flatMap((stage) => stage.jobs);
  return (
    jobs.find((job) => job.status === 'failure') ??
    jobs.find((job) => job.status === 'running') ??
    [...jobs].reverse().find((job) => job.log) ??
    jobs[0]
  );
}
