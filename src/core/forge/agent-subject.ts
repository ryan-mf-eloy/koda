import type { ForgeCheckoutPlan } from '../code';
import type { IssueView, PipelineView, PullRequestView } from '@koda/contracts/entities/forge';
import { cachedThread, cachedPull, cachedIssue, cachedPipeline } from './cache';
import type { ForgeAction } from './agent-ports';
import type { Client } from './client';
import { present, rawPull } from './pulls';
import { issue } from './issues';
import { pipeline } from './pipelines';
import { digest, fail, id, oid, row } from './protocol';
import { reads } from './agent-access';

function pullIdentity(p: PullRequestView) {
  return {
    kind: 'pull' as const,
    number: p.number,
    head: p.headSha,
    source: p.sourceBranch,
    base: p.targetBranch,
    state: p.state,
    created: p.createdAt,
  };
}
function issueIdentity(p: IssueView & { at: string }) {
  return {
    kind: 'issue' as const,
    number: p.number,
    state: p.state,
    created: p.createdAt,
    updated: p.at,
  };
}
function runIdentity(p: PipelineView & { attempt: string }) {
  return {
    kind: 'pipeline' as const,
    id: p.id,
    head: p.commitSha,
    branch: p.branch,
    attempt: p.attempt,
    status: p.status,
  };
}
export function subject(c: Client, a: ForgeAction, w: ForgeCheckoutPlan) {
  if (reads(a.kind) || a.kind === 'issue_create') return;
  if (a.kind === 'pr_create' || a.kind === 'ci_dispatch') {
    const branch = a.kind === 'pr_create' ? a.head : a.ref;
    if (!w.headSha || w.branch !== branch || (a.kind === 'pr_create' && branch === a.base))
      fail('forge.pr_head_mismatch');
    return { kind: 'branch' as const, branch, head: w.headSha };
  }
  if (a.kind === 'ci_rerun' || a.kind === 'ci_cancel') {
    const p = cachedPipeline(c, a.pipeline_id) ?? fail('forge.not_found');
    if (p.repoId !== c.t.repoId || p.id !== a.pipeline_id) fail('forge.not_found');
    const active = p.status === 'running' || p.status === 'queued';
    if ((a.kind === 'ci_cancel') !== active) fail('forge.action_unsupported');
    return runIdentity(p);
  }
  if (a.kind === 'issue_close' || a.kind === 'issue_comment') {
    const p = cachedIssue(c, a.number) ?? fail('forge.not_found');
    if (p.repoId !== c.t.repoId || p.number !== a.number) fail('forge.not_found');
    if (a.kind === 'issue_close' && p.state === 'closed') fail('forge.action_unsupported');
    return issueIdentity(p);
  }
  const p =
    a.kind === 'pr_reply'
      ? cachedThread(c, a.thread_id)
      : 'number' in a
        ? cachedPull(c, a.number)
        : null;
  if (!p || p.repoId !== c.t.repoId || ('number' in a && p.number !== a.number))
    fail('forge.not_found');
  if (a.kind === 'pr_merge' && p.state !== 'open') fail('forge.not_mergeable');
  const root =
    a.kind === 'pr_reply'
      ? (p.comments.find((m) => m.threadId === a.thread_id)?.id ?? fail('forge.not_found'))
      : undefined;
  return { ...pullIdentity(p), root };
}
export type Subject = ReturnType<typeof subject>;

export function describe(a: ForgeAction, s: Subject) {
  if (s?.kind === 'pull')
    return (
      '#' +
      s.number +
      ' → ' +
      s.base +
      ' @ ' +
      s.head +
      (a.kind === 'pr_merge' ? ' (' + a.method + ')' : '')
    );
  if (s?.kind === 'pipeline') return s.id + ' @ ' + s.head + ' (' + s.attempt + ')';
  if (a.kind === 'pr_create' && s?.kind === 'branch')
    return a.head + ' → ' + a.base + ' @ ' + s.head;
  if (a.kind === 'ci_dispatch' && s?.kind === 'branch')
    return a.workflow + ' @ ' + a.ref + ' ' + s.head;
  if ('number' in a) return '#' + a.number;
  if ('pipeline_id' in a) return a.pipeline_id;
  return a.kind === 'ci_list' ? (a.ref ?? '') : '';
}

async function branchHead(c: Client, branch: string) {
  const encoded = encodeURIComponent(branch);
  if (c.gh) {
    const path = branch.split('/').map(encodeURIComponent).join('/');
    const v = row(await c.get('/git/ref/heads/' + path));
    if (v.ref !== 'refs/heads/' + branch) fail('forge.head_changed');
    return oid(c.t, row(v.object).sha);
  }
  const v = row(await c.get((c.gl ? '/repository/branches/' : '/refs/branches/') + encoded));
  if (v.name !== branch) fail('forge.head_changed');
  return oid(c.t, c.gl ? id(row(v.commit).id) : row(v.target).hash);
}

export async function refresh(c: Client, s: Subject) {
  if (!s) return;
  switch (s.kind) {
    case 'branch':
      if ((await branchHead(c, s.branch)) !== s.head) fail('forge.head_changed');
      return;
    case 'pull': {
      const latest = pullIdentity(present(c, await rawPull(c, s.number)));
      if (digest({ ...latest, root: s.root }) !== digest(s)) fail('forge.head_changed');
      return;
    }
    case 'issue':
      await issue(c, s.number);
      if (digest(issueIdentity(cachedIssue(c, s.number) ?? fail())) !== digest(s))
        fail('code.hash_stale');
      return;
    case 'pipeline':
      await pipeline(c, s.id);
      if (digest(runIdentity(cachedPipeline(c, s.id) ?? fail())) !== digest(s))
        fail('forge.head_changed');
  }
}
