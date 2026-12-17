import type { KodaInputs } from '@koda/contracts/rpc';
import { cachedPull, savePull, attribution } from './cache';
import type { Client } from './client';
import { fail, row, text, wait, type Row } from './protocol';
import { rawPull, project, present } from './pulls';

type Merge = KodaInputs['code']['merge'];
type Auto = KodaInputs['code']['setAutoMerge'];
function methodAllowed(c: Client, project: Row, v: Row, method: Merge['method']) {
  if (c.gh)
    return (
      project['allow_' + (method === 'merge' ? 'merge' : method) + '_merge'] === true ||
      (method === 'merge' && project.allow_merge_commit === true)
    );
  if (c.gl)
    return (
      method !== 'rebase' &&
      project.merge_method === 'merge' &&
      (method === 'squash' ? project.squash_option !== 'never' : project.squash_option !== 'always')
    );
  const branch = row(row(v.destination).branch);
  const allowed = branch.merge_strategies ?? project.merge_strategies;
  return Array.isArray(allowed) && allowed.includes(strategy(method));
}
function strategy(m: Merge['method']) {
  return m === 'merge' ? 'merge_commit' : m === 'rebase' ? 'rebase_merge' : 'squash';
}
async function queued(c: Client, path: string, body: unknown, location?: string) {
  const link = location ?? text(row(row(row(body).links).self).href);
  if (!URL.canParse(link, c.root.origin)) fail('integrations.host_not_allowed');
  const u = new URL(link, c.root.origin);
  if (
    u.origin !== c.root.origin ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !u.pathname.startsWith(c.root.base + path + '/task-status/') ||
    !/^(?:[-\w]+|%7[Bb][-\w]+%7[Dd])$/.test(
      u.pathname.slice((c.root.base + path + '/task-status/').length),
    )
  )
    fail('integrations.host_not_allowed');
  for (let i = 0; i < 15; i++) {
    if (i) await wait(c.d.clock, 2000, c.signal);
    const r = await c.request(u.pathname.slice(c.root.base.length));
    const status = row(r.data).task_status ?? row(r.data).status;
    if (status === 'SUCCESS' || status === 'MERGED') return;
    if (status === 'FAILED' || status === 'ERROR') fail('forge.not_mergeable');
  }
  fail();
}
export async function merge(c: Client, input: Merge) {
  const { number: n, expectedHeadSha: sha, method } = input;
  const v = await rawPull(c, n),
    p = present(c, v);
  if (p.headSha !== sha) fail('forge.head_changed');
  if (p.state !== 'open') fail('forge.not_mergeable');
  if (c.bb && !input.acceptNonAtomicHead) fail('forge.head_changed');
  const config = await project(c);
  if (c.bb && !row(row(v.destination).branch).merge_strategies) {
    const target = row(await c.get('/refs/branches/' + encodeURIComponent(p.targetBranch)));
    if (target.name !== p.targetBranch) fail('forge.method_not_allowed');
    config.merge_strategies = target.merge_strategies;
  }
  if (!methodAllowed(c, config, v, method)) fail('forge.method_not_allowed');
  const remove = input.deleteBranch ?? !!attribution(c, n);
  const path = c.pulls + '/' + n + '/merge';
  if (c.bb) {
    const latest = present(c, await rawPull(c, n));
    if (latest.headSha !== sha || latest.state !== 'open' || latest.targetBranch !== p.targetBranch)
      fail('forge.head_changed');
    const result = await c.request(path, {
      method: 'POST',
      body: { merge_strategy: strategy(method), close_source_branch: remove },
    });
    if (result.status === 202) await queued(c, path, result.data, result.location);
  } else {
    const result = row(
      await c.write(
        path,
        c.gh
          ? { sha, merge_method: method }
          : { sha, squash: method === 'squash', should_remove_source_branch: remove },
        'PUT',
      ),
    );
    if (c.gh && result.merged !== true) fail('forge.not_mergeable');
  }
  const confirmed = present(c, await rawPull(c, n));
  if (confirmed.state !== 'merged' || confirmed.headSha !== sha) fail();
  savePull(c, confirmed);
  if (
    c.gh &&
    remove &&
    row(row(v.head).repo).full_name === c.t.path &&
    p.sourceBranch !== config.default_branch &&
    p.sourceBranch !== p.targetBranch
  ) {
    const ref = p.sourceBranch
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    const latest = row(await c.get('/git/ref/heads/' + ref));
    if (row(latest.object).sha === sha)
      await c.write('/git/refs/heads/' + ref, undefined, 'DELETE');
  }
  return confirmed;
}
export async function auto(c: Client, i: Auto) {
  if (c.bb) fail('forge.auto_merge_unavailable');
  const prev = cachedPull(c, i.number) ?? fail('forge.head_changed');
  const v = await rawPull(c, i.number);
  const p = present(c, v);
  if (p.headSha !== prev.headSha) fail('forge.head_changed');
  const config = await project(c);
  if (i.enabled && !methodAllowed(c, config, v, i.method)) fail('forge.method_not_allowed');
  if (c.gh) {
    if (i.enabled && config.allow_auto_merge !== true) fail('forge.auto_merge_disabled');
    const verb = i.enabled ? 'enable' : 'disable';
    const data = await c.graph(
      'mutation($input:' +
        (i.enabled ? 'Enable' : 'Disable') +
        'PullRequestAutoMergeInput!){' +
        verb +
        'PullRequestAutoMerge(input:$input){pullRequest{autoMergeRequest{enabledAt}}}}',
      {
        input: {
          pullRequestId: text(v.node_id),
          ...(i.enabled ? { expectedHeadOid: p.headSha, mergeMethod: i.method.toUpperCase() } : {}),
        },
      },
    );
    if (!!row(row(data[verb + 'PullRequestAutoMerge']).pullRequest).autoMergeRequest !== i.enabled)
      fail();
  } else {
    const path = c.pulls + '/' + i.number;
    if (i.enabled)
      await c.write(
        path + '/merge',
        { sha: p.headSha, auto_merge: true, squash: i.method === 'squash' },
        'PUT',
      );
    else await c.write(path + '/cancel_merge_when_pipeline_succeeds');
  }
  const actual = await rawPull(c, i.number);
  const result = present(c, actual);
  if (c.gl && (result.autoMerge ?? !!actual.merge_when_pipeline_succeeds) !== i.enabled) fail();
  result.autoMerge = i.enabled;
  savePull(c, result);
  return result;
}
