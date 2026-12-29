import type { PipelineView } from '@koda/contracts/entities/forge';
import type { Client } from './client';
import { matchesGitLabPipeline, status } from './jobs';
import { all } from './pages';
import { runs } from './pipelines';
import { fail, id, num, oid, row, rows, segment, stamp, text, type Row } from './protocol';
import { login } from './reviews';

/** Newest manual runs of one branch that this account started at or after `since`. */
async function started(c: Client, ref: string, path: string, since: number) {
  const branch = encodeURIComponent(ref);
  const list = c.gh
    ? path.replace(/dispatches$/, 'runs?event=workflow_dispatch&per_page=100&branch=' + branch)
    : c.gl
      ? '/pipelines?source=api&per_page=100&ref=' +
        branch +
        '&username=' +
        encodeURIComponent(c.t.handle)
      : '/pipelines/?sort=-created_on&pagelen=100&target.ref_name=' + branch;
  const data = await c.get(list);
  const found = rows(c.gl ? data : row(data)[c.gh ? 'workflow_runs' : 'values']);
  return found.filter((v) => {
    if ((v.head_branch ?? v.ref ?? row(v.target ?? {}).ref_name) !== ref) return false;
    if (Date.parse(stamp(v.created_at ?? v.created_on)) < since) return false;
    const user = v.actor ?? v.creator;
    return user === undefined || login(user) === c.t.handle;
  });
}
/** Starts one run. A lost answer is resolved from the runs that exist now (L20 §5.9, R4070). */
async function start(c: Client, ref: string, path: string, body: unknown) {
  const repeated = await c.receipts.settle(
    { path, method: 'POST', body },
    async (since) => {
      const found = await started(c, ref, path, since);
      // The provider does not return the inputs, so two runs cannot be told apart.
      if (found.length > 1) return 'unclear';
      return found.length ? 'done' : 'absent';
    },
    'event',
  );
  if (!repeated) await c.write(path, body);
}
export async function dispatch(
  c: Client,
  workflow: string,
  ref: string,
  inputs: Record<string, unknown> = {},
) {
  if (c.gh)
    return start(c, ref, '/actions/workflows/' + segment(workflow) + '/dispatches', {
      ref,
      inputs,
    });
  if (c.gl) {
    if (workflow !== '.gitlab-ci.yml' && workflow !== 'default') fail('forge.action_unsupported');
    return start(c, ref, '/pipeline', {
      ref,
      variables: Object.entries(inputs).map(([key, v]) => ({ key, value: String(v) })),
    });
  }
  return start(c, ref, '/pipelines/', {
    target: {
      type: 'pipeline_ref_target',
      ref_type: 'branch',
      ref_name: ref,
      ...(workflow === 'default' ? {} : { selector: { type: 'custom', pattern: workflow } }),
    },
    variables: Object.entries(inputs).map(([key, v]) => ({ key, value: String(v) })),
  });
}
export async function cancel(c: Client, n: string) {
  const path = runs(c) + '/' + segment(n);
  const write = { path: path + (c.bb ? '/stopPipeline' : '/cancel'), method: 'POST' };
  const stopped = async () => (active(row(await c.get(path))) ? 'absent' : 'done');
  if (!(await c.receipts.settle(write, stopped, 'set'))) await c.write(write.path);
}
function active(v: Row) {
  return ['running', 'queued'].includes(status(v));
}
type RetryTarget = Pick<PipelineView, 'id' | 'commitSha'>;
async function stillFailed(c: Client, path: string, n: string, expected?: RetryTarget) {
  const job = row(await c.get(path));
  const failed = status(job) === 'failure';
  if (!expected) {
    if (id(job.id) !== n) fail();
    return failed;
  }
  // The panel may skip resolved jobs. An agent must account for each approved effect.
  if (!failed || id(job.id) !== n || !matchesGitLabPipeline(job, expected.id, expected.commitSha))
    fail('forge.head_changed');
  return true;
}
/**
 * True when the provider already runs, or ran, this work again under another id. A retried job
 * keeps its old id and its old failure, so its own status cannot tell (R4070).
 */
async function replaced(c: Client, path: string, v: Row) {
  if (c.gl) {
    if (!v.pipeline) return false;
    const jobs = await all(c, '/pipelines/' + segment(row(v.pipeline).id) + '/jobs');
    return !jobs.some((job) => id(job.id) === id(v.id));
  }
  if (path.startsWith('/actions/')) {
    if (v.run_id === undefined || v.run_attempt === undefined) return false;
    const run = row(await c.get('/actions/runs/' + segment(v.run_id)));
    return num(run.run_attempt) > num(v.run_attempt);
  }
  if (v.head_sha === undefined) return false;
  const name = encodeURIComponent(text(v.name));
  const latest = await all(
    c,
    '/commits/' + oid(c.t, v.head_sha) + '/check-runs?filter=latest&check_name=' + name,
    'check_runs',
  );
  const app = (check: Row) => (check.app ? id(row(check.app).id) : undefined);
  const same = latest.filter((check) => check.name === v.name && app(check) === app(v));
  return same.length > 0 && !same.some((check) => id(check.id) === id(v.id));
}
/** Sends one retry, or accepts the earlier copy whose answer was lost. */
async function again(c: Client, path: string, action: string) {
  const write = { path: path + action, method: 'POST' };
  const repeated = await c.receipts.settle(
    write,
    async (since) => {
      const v = row(await c.get(path));
      if (active(v)) return 'done';
      if (!path.startsWith('/actions/runs/'))
        return (await replaced(c, path, v)) ? 'done' : 'absent';
      const at = v.run_started_at;
      return at !== undefined && Date.parse(stamp(at)) >= since ? 'done' : 'absent';
    },
    'event',
  );
  if (!repeated) await c.write(write.path);
}
/** Where one retry goes. Only `run:<id>` names a workflow run; a bare number is a job (R4049). */
function retryTarget(c: Client, raw: string, n: string) {
  if (c.gl) return { path: '/jobs/' + n, action: '/retry' };
  if (raw.startsWith('check:')) return { path: '/check-runs/' + n, action: '/rerequest' };
  return { path: '/actions/jobs/' + n, action: '/rerun' };
}
export async function retry(c: Client, ids: string[], failedOnly = false, expected?: RetryTarget) {
  if (c.bb) fail('forge.action_unsupported');
  for (const raw of new Set(ids)) {
    const n = segment(raw.replace(/^(check|run):/, ''));
    if (!/^\d+$/.test(n)) fail('forge.action_unsupported');
    if (c.gl && n !== raw) fail('forge.action_unsupported');
    if (raw.startsWith('run:')) {
      await again(c, '/actions/runs/' + n, failedOnly ? '/rerun-failed-jobs' : '/rerun');
      continue;
    }
    const { path, action } = retryTarget(c, raw, n);
    if (failedOnly && !(await stillFailed(c, path, n, expected))) continue;
    await again(c, path, action);
  }
}
