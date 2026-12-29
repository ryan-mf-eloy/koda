import { PullRequestSchema, type PullRequestView } from '@koda/contracts/entities/forge';
import type { Client } from './client';
import { attribution, savePull } from './cache';
import { all } from './pages';
import { fail, id, num, oid, parse, row, rows, stamp, text, wrap, type Row } from './protocol';
import { suggested } from './target';
import { login, timeline } from './reviews';
import { checks } from './jobs';
import { pullSummary, recentComments } from './pull-summary';
import type { PullSource } from './ports';

export async function project(c: Client) {
  const repo = row(await c.get(''));
  if (
    c.gl &&
    repo.repository_object_format !== undefined &&
    c.t.format !== repo.repository_object_format
  )
    fail('forge.object_format_mismatch');
  const name = repo.full_name ?? repo.path_with_namespace;
  if (name && text(name).toLowerCase() !== c.t.path.toLowerCase()) fail('git.url_refused');
  return repo;
}
export function branches(c: Client, v: Row) {
  if (c.gl)
    return {
      headSha: oid(c.t, v.sha),
      sourceBranch: text(v.source_branch),
      targetBranch: text(v.target_branch),
    };
  const source = row(c.bb ? v.source : v.head),
    dest = row(c.bb ? v.destination : v.base);
  const target = c.bb ? dest.repository : dest.repo;
  if (
    target &&
    row(target).full_name &&
    text(row(target).full_name).toLowerCase() !== c.t.path.toLowerCase()
  )
    fail('git.url_refused');
  return {
    headSha: oid(c.t, c.bb ? row(source.commit).hash : source.sha),
    sourceBranch: text(c.bb ? row(source.branch).name : source.ref),
    targetBranch: text(c.bb ? row(dest.branch).name : dest.ref),
  };
}
export function sameRepository(c: Client, v: Row) {
  if (c.gl) return id(v.source_project_id) === id(v.target_project_id);
  if (c.gh) return text(row(row(v.head).repo).full_name).toLowerCase() === c.t.path.toLowerCase();
  return id(row(row(v.source).repository).uuid) === id(row(row(v.destination).repository).uuid);
}
export async function source(c: Client, n: number): Promise<PullSource> {
  const v = await rawPull(c, n);
  const { headSha, sourceBranch: branch } = branches(c, v);
  if (sameRepository(c, v)) return { headSha, branch, source: 'same-repo' };
  if (!c.bb) return { headSha, branch, source: 'fork' };
  const repo = row(row(v.source).repository);
  const name = text(repo.full_name);
  if (
    !/^[-\w.]+\/[-\w.]+$/.test(name) ||
    name.split('/')[0] !== c.t.path.split('/')[0] ||
    name.split('/').some((p) => p === '.' || p === '..')
  )
    fail('git.url_refused');
  const full =
    repo.links && row(repo.links).clone ? repo : row(await c.get('@/2.0/repositories/' + name));
  if (full.uuid !== repo.uuid || full.full_name !== name) fail('git.url_refused');
  const cloneUrl = rows(row(full.links).clone).find((link) => link.name === 'https')?.href;
  if (
    cloneUrl !== 'https://bitbucket.org/' + name + '.git' &&
    cloneUrl !== 'https://bitbucket.org/' + name
  )
    fail('git.url_refused');
  return { headSha, branch, source: 'fork', cloneUrl };
}
export function state(v: Row) {
  switch (v.state) {
    case 'OPEN':
    case 'open':
    case 'opened':
      return v.draft ? 'draft' : 'open';
    case 'MERGED':
    case 'merged':
      return 'merged';
    case 'closed':
    case 'DECLINED':
    case 'SUPERSEDED':
      return v.merged_at || v.merged ? 'merged' : 'closed';
    default:
      return fail();
  }
}
function mergeable(v: Row) {
  const m = v.detailed_merge_status ?? v.mergeable_state;
  if (m === 'clean' || m === 'mergeable') return 'clean';
  if (m === 'dirty' || m === 'conflict') return 'conflicts';
  return ['blocked', 'behind', 'unstable', 'not_approved', 'ci_must_pass', 'draft_status'].includes(
    String(m),
  )
    ? 'blocked'
    : 'checking';
}
export function present(c: Client, v: Row) {
  const number = num(v.number ?? v.iid ?? v.id);
  const a = attribution(c, number);
  const reviewers = new Map<string, string>();
  for (const r of rows(v.requested_reviewers ?? v.reviewers ?? []))
    reviewers.set(login(r), 'pending');
  for (const r of rows(v.participants ?? []))
    if (r.role !== 'AUTHOR')
      reviewers.set(
        login(r.user),
        r.approved ? 'approved' : r.state === 'changes_requested' ? 'changes-requested' : 'pending',
      );
  const linked = c.d.linked?.(c.t.repoId, number);
  const refs = branches(c, v);
  const fixAgentId = suggested(c, number, refs.sourceBranch).agentId;
  return parse(PullRequestSchema, {
    repoId: c.t.repoId,
    number,
    title: text(v.title),
    body: wrap(v.body ?? v.description),
    state: state(v),
    author: {
      name: login(v.user ?? v.author),
      ...(a?.agent_id ? { kind: 'agent', agentId: a.agent_id } : { kind: 'human' }),
    },
    ...refs,
    ...(fixAgentId ? { fixAgentId } : {}),
    commentCount:
      c.gh && v.comments !== undefined && v.review_comments !== undefined
        ? num(v.comments) + num(v.review_comments)
        : v.user_notes_count === undefined
          ? null
          : num(v.user_notes_count),
    added: v.additions ?? null,
    removed: v.deletions ?? null,
    filesChanged: v.changed_files ?? null,
    commits: v.commits ?? null,
    labels: Array.isArray(v.labels)
      ? v.labels.map((x: unknown) => (typeof x === 'string' ? x : row(x).name))
      : [],
    reviewers: [...reviewers].map(([name, state]) => ({ name, state })),
    reviewDecision: [...reviewers.values()].includes('changes-requested')
      ? 'changes-requested'
      : 'review-required',
    mergeable: mergeable(v),
    checks: [],
    comments: [],
    createdAt: stamp(v.created_at ?? v.created_on),
    updatedAt: stamp(v.updated_at ?? v.updated_on),
    ...(linked ? { linked } : {}),
    ...(c.gl && typeof v.auto_merge === 'boolean' ? { autoMerge: v.auto_merge } : {}),
  });
}
export async function rawPull(c: Client, n: number) {
  if (c.gl) await project(c);
  const v = row(await c.get(c.pulls + '/' + n));
  if (num(v.number ?? v.iid ?? v.id) !== n) fail();
  return v;
}
function everyState(c: Client) {
  return c.bb ? '?state=OPEN&state=MERGED&state=DECLINED&state=SUPERSEDED' : '?state=all';
}
export async function pulls(c: Client, stateFilter: PullRequestView['state'] | 'all') {
  if (c.gl) await project(c);
  const values = await all(c, c.pulls + everyState(c), undefined, true);
  const items = values.map((v) => present(c, v));
  return items
    .map((p) => savePull(c, p))
    .filter((p) => stateFilter === 'all' || p.state === stateFilter)
    .map(pullSummary);
}
/** Pulls in every state opened at or after `since`, to find one whose create answer was lost. */
export async function created(c: Client, since: number) {
  const values = await all(c, c.pulls + everyState(c));
  return values.filter((v) => Date.parse(stamp(v.created_at ?? v.created_on)) >= since);
}
export async function detail(c: Client, n: number) {
  return (await checkedPull(c, n)).pull;
}
export async function checkedPull(c: Client, n: number) {
  const v = await rawPull(c, n),
    p = present(c, v);
  const result = await timeline(c, n);
  p.commentCount = result.items.reduce((sum, item) => sum + 1 + (item.replies?.length ?? 0), 0);
  p.comments = recentComments(result.items);
  if (c.gh) {
    p.reviewDecision =
      result.decision === 'APPROVED'
        ? 'approved'
        : result.decision === 'CHANGES_REQUESTED'
          ? 'changes-requested'
          : 'review-required';
    p.autoMerge = result.auto;
  } else if (c.gl) {
    const approvals = row(await c.get(c.pulls + '/' + n + '/approvals'));
    if (approvals.approved === true) p.reviewDecision = 'approved';
    for (const r of rows(approvals.approved_by ?? []))
      p.reviewers.push({ name: login(r.user), state: 'approved' });
  } else {
    const list = await all(c, c.pulls + '/' + n + '/mergeability/checks');
    if (list.some((x) => x.blocking === true))
      p.mergeable = list.some((x) => x.blocking && /conflict/i.test(String(x.name)))
        ? 'conflicts'
        : 'blocked';
    else if (list.length && list.every((x) => x.blocking === false)) p.mergeable = 'clean';
    if (p.reviewDecision !== 'changes-requested' && p.reviewers.some((x) => x.state === 'approved'))
      p.reviewDecision = 'approved';
  }
  const jobs = await checks(c, v, p.headSha);
  p.checks = jobs.items;
  savePull(c, p, jobs);
  return { pull: p, pipelineId: jobs.pipelineId };
}
