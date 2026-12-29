import { attemptKey, summary } from './explanations';
import { PipelineSchema, type PipelineView } from '@koda/contracts/entities/forge';
import { all } from './pages';
import { savePipeline } from './cache';
import { duration, job, matchesGitLabPipeline, status } from './jobs';
import { project } from './pulls';
import { enrich, workflowPath } from './workflow';
import { fail, id, oid, parse, row, segment, stamp, text, wrap, type Row } from './protocol';
import type { Client } from './client';

function trigger(value: unknown) {
  switch (value) {
    case 'pull_request':
    case 'pull_request_target':
    case 'merge_request_event':
    case 'PULL_REQUEST':
      return 'pull-request';
    case 'schedule':
    case 'SCHEDULE':
    case 'SCHEDULED':
      return 'schedule';
    case 'push':
    case 'PUSH':
      return 'push';
    case 'workflow_dispatch':
    case 'manual':
    case 'MANUAL':
    case 'web':
    case 'api':
    case 'trigger':
      return 'manual';
    default:
      return 'other';
  }
}
function grouped(c: Client, jobs: Row[], pipelineId: string) {
  const map = new Map<string, PipelineView['stages'][number]>();
  for (const v of jobs) {
    const name = c.gl ? text(v.stage) : c.bb && v.stage ? text(row(v.stage).name) : 'Jobs';
    const stage = map.get(name) ?? { name, jobs: [] };
    stage.jobs.push(job(v, c.bb ? pipelineId + ':' : ''));
    map.set(name, stage);
  }
  return [...map.values()];
}
export function runs(c: Client) {
  return c.gh ? '/actions/runs' : '/pipelines';
}
async function view(c: Client, v: Row, full: boolean) {
  const pipelineId = id(v.id ?? v.uuid),
    target = c.bb ? row(v.target) : v;
  const sha = oid(c.t, c.bb ? row(target.commit).hash : (v.sha ?? v.head_sha));
  const commit = c.gl
    ? row(await c.get('/repository/commits/' + sha))
    : row(c.bb ? target.commit : v.head_commit);
  const path = runs(c) + '/' + segment(pipelineId);
  const list = full
    ? await all(c, path + (c.bb ? '/steps' : '/jobs'), c.gh ? 'jobs' : undefined)
    : [];
  const stages = grouped(c, list, pipelineId);
  const attempt = id(v.run_attempt ?? v.updated_at ?? v.completed_on ?? v.uuid);
  const at = stamp(v.run_started_at ?? v.started_at ?? v.created_at ?? v.created_on);
  const key = attemptKey(c, pipelineId, attempt);
  const p = parse(PipelineSchema, {
    attemptKey: key,
    repoId: c.t.repoId,
    id: pipelineId,
    name: v.name ?? (c.bb ? target.ref_name : undefined) ?? pipelineId,
    branch: target.ref_name ?? v.head_branch ?? v.ref,
    commitSha: sha,
    ...(c.gh && workflowPath(v.path)
      ? { workflowUrl: 'https://' + c.t.host + '/' + c.t.path + '/blob/' + sha + '/' + v.path }
      : {}),
    commitMessage: wrap(commit.message),
    startedAt: at,
    status: status(v),
    trigger: trigger(c.bb ? row(v.trigger).name : (v.event ?? v.source)),
    stages,
    ...duration(v),
  });
  const answer = summary(c, p.id, key);
  if (typeof answer === 'string') p.failureSummary = answer;
  if (!c.agent && c.gh && full && workflowPath(v.path) && stages.length)
    enrich(c, v.path, p, attempt);
  savePipeline(c, p, attempt);
  return p;
}
export async function pipeline(c: Client, n: string) {
  if (c.gl) await project(c);
  const v = row(await c.get(runs(c) + '/' + segment(n)));
  if (id(v.id ?? v.uuid) !== n) fail();
  return view(c, v, true);
}
export async function pipelines(c: Client, branch?: string) {
  if (c.gl) await project(c);
  const path =
    runs(c) +
    (branch && !c.bb ? '?' + (c.gh ? 'branch' : 'ref') + '=' + encodeURIComponent(branch) : '');
  const list = await all(c, path, c.gh ? 'workflow_runs' : undefined, true);
  const result: PipelineView[] = [];
  for (const v of list) {
    const p = await view(c, v, false);
    if (!branch || branch === p.branch) result.push(p);
  }
  return result;
}
