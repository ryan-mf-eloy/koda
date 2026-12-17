import type { KodaInputs } from '@koda/contracts/rpc';
import { savePull } from './cache';
import type { Client } from './client';
import { fail, id, row, rows, text } from './protocol';
import { rawPull, project, present } from './pulls';
import { login } from './reviews';
import { all } from './pages';
type Code = KodaInputs['code'];
export function worktree(c: Client, n: number, tree: string | null, branch: string) {
  return c.d.db.conn
    .prepare(
      "select id from worktrees where repo_id=? and (origin_pull_number=? or (id=? and branch=?)) and state='ready' order by updated_at desc limit 1",
    )
    .pluck()
    .get(c.t.repoId, n, tree, branch);
}
export function agent(c: Client, tree: string) {
  const answer = c.d.db.conn
    .prepare(
      "select lead_agent_id from conversations join sessions on active_session_id=sessions.id where worktree_id=? and conversations.kind='session' and sessions.status='active' order by sessions.created_at desc limit 1",
    )
    .pluck()
    .get(tree);
  return typeof answer === 'string' ? answer : undefined;
}
export async function create(
  c: Client,
  i: Code['createPull'],
  expected?: { branch: string; headSha: string; agentId: string },
) {
  const { branch, headSha } = await c.d.pushed(i.worktreeId, c.signal);
  if (expected && (expected.branch !== branch || expected.headSha !== headSha))
    fail('forge.head_changed');
  const draft = i.draft ?? c.d.draftPrs();
  const config = await project(c);
  const base = i.base ?? text(c.bb ? row(config.mainbranch).name : config.default_branch);
  const body = c.gh
    ? { title: i.title, head: branch, base, body: i.body, draft }
    : c.gl
      ? {
          title: draft ? 'Draft: ' + i.title : i.title,
          description: i.body,
          source_branch: branch,
          target_branch: base,
        }
      : {
          title: i.title,
          description: i.body,
          draft,
          source: { branch: { name: branch } },
          destination: { branch: { name: base } },
        };
  const pending = c.receipts.pending(c.pulls, 'POST', body);
  let result: Awaited<ReturnType<typeof rawPull>>;
  if (typeof pending === 'number') {
    const matches = (await all(c, c.pulls)).filter((v) => {
      const item = present(c, v);
      return (
        item.author.name === c.t.handle &&
        item.sourceBranch === branch &&
        item.targetBranch === base &&
        item.headSha === headSha &&
        item.title === body.title &&
        item.body === i.body &&
        Date.parse(item.createdAt) >= Math.floor(pending / 1000) * 1000
      );
    });
    if (matches.length !== 1) fail();
    result = matches[0] ?? fail();
  } else result = row(await c.write(c.pulls, body));
  const p = present(c, result);
  if (p.sourceBranch !== branch || p.headSha !== headSha || p.targetBranch !== base)
    fail('forge.head_changed');
  if (
    expected &&
    (p.author.name !== c.t.handle ||
      p.title !== body.title ||
      p.body !== i.body ||
      (p.state === 'draft') !== draft)
  )
    fail();
  c.check();
  c.d.db.write(({ conn }) =>
    conn
      .prepare(
        'insert into koda_pulls(repo_id,number,branch,worktree_id,agent_id,account_id,created_at) values(?,?,?,?,?,?,?)',
      )
      .run(
        c.t.repoId,
        p.number,
        branch,
        i.worktreeId,
        expected?.agentId ?? agent(c, i.worktreeId) ?? null,
        c.t.accountId,
        c.d.clock.now(),
      ),
  );
  const authored = present(c, result);
  savePull(c, authored);
  c.receipts.confirm(c.pulls, 'POST', body);
  return authored;
}
export async function update(c: Client, i: Code['updatePull']) {
  const v = await rawPull(c, i.number);
  const path = c.pulls + '/' + i.number;
  if (c.bb && i.state === 'open' && v.state !== 'OPEN') fail('forge.action_unsupported');
  const changes: Record<string, unknown> = {};
  if (i.title !== undefined) changes.title = i.title;
  if (i.body !== undefined) changes[c.gh ? 'body' : 'description'] = i.body;
  if (i.ready !== undefined && c.gl) {
    const title = text(i.title ?? v.title).replace(/^(?:Draft:|\[Draft\]|\(Draft\))\s*/i, '');
    changes.title = i.ready ? title : 'Draft: ' + title;
  }
  if (i.ready !== undefined && c.bb) changes.draft = !i.ready;
  if (i.state && c.gh) changes.state = i.state;
  if (i.state && c.gl) changes.state_event = i.state === 'open' ? 'reopen' : 'close';
  if (Object.keys(changes).length) await c.write(path, changes, c.gh ? 'PATCH' : 'PUT');
  if (c.bb && i.state === 'closed') await c.write(path + '/decline');
  if (c.gh && i.ready !== undefined) {
    const name = i.ready ? 'markPullRequestReadyForReview' : 'convertPullRequestToDraft';
    await c.graph('mutation($id:ID!){' + name + '(input:{pullRequestId:$id}){pullRequest{id}}}', {
      id: text(v.node_id),
    });
  }
  const p = present(c, await rawPull(c, i.number));
  if (
    (i.state === 'closed' && p.state !== 'closed') ||
    (i.state === 'open' && !['open', 'draft'].includes(p.state)) ||
    (i.ready !== undefined && i.ready === (p.state === 'draft')) ||
    (i.body !== undefined && i.body !== p.body)
  )
    fail();
  savePull(c, p);
  return p;
}
export async function request(c: Client, n: number, handle: string) {
  const path = c.pulls + '/' + n;
  const v = await rawPull(c, n);
  if (c.gh) await c.write(path + '/requested_reviewers', { reviewers: [handle] });
  else {
    const selected = (
      await all(c, c.gl ? '/members/all?query=' + encodeURIComponent(handle) : '/default-reviewers')
    ).filter((x) => login(x) === handle || x.uuid === handle);
    const user = selected[0];
    if (!user || selected.length !== 1) fail('forge.not_found');
    const existing = rows(v.reviewers ?? []);
    const reviewers = [...existing, user];
    await c.write(
      path,
      c.gl
        ? { reviewer_ids: reviewers.map((r) => Number(id(r.id))) }
        : { reviewers: reviewers.map((r) => ({ uuid: id(r.uuid) })) },
      'PUT',
    );
  }
  const p = present(c, await rawPull(c, n));
  if (!p.reviewers.some((r) => r.name === handle)) fail();
  savePull(c, p);
  return p;
}
