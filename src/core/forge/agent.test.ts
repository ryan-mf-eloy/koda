import { expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { at, caller, setup, pull, sha } from './fixture';
import { agentFixture } from './agent-fixture';

const fixture = setup(migratedTestDb, seedToolRun);
it('L09 AC 7 / L16 AC 9: expose only the linked account, opted-in scope and active credential', async () => {
  const f = agentFixture(fixture(() => Response.json([])));
  const exposed = () => f.agent.access('pr_list', f.ctx);
  expect(exposed()?.accountId).toBe(f.target.accountId);
  f.grant.access = 'read';
  expect(f.agent.access('pr_merge', f.ctx)).toBeNull();
  expect(exposed()).toBeTruthy();
  f.enabled.delete('repo:read');
  expect(exposed()).toBeNull();
  f.enabled.add('repo:read');
  f.members.length = 0;
  expect(exposed()).toBeNull();
  f.members.push(f.agentId);
  f.db.write(({ conn }) =>
    conn.prepare('update integration_accounts set expires_at=?').run(f.clock.now()),
  );
  expect(exposed()).toBeNull();
  expect(f.send).not.toHaveBeenCalled();
});
it('L20 AC 12: planning is offline and the same pull number on a different head cannot be merged', async () => {
  let head = sha;
  const f = agentFixture(
    fixture((_r, p) =>
      p.endsWith('/pulls')
        ? Response.json([pull])
        : Response.json({ ...pull, head: { ...pull.head, sha: head } }),
    ),
  );
  await f.service.listPulls(f.list, caller);
  f.send.mockClear();
  const plan = await f.plan({ kind: 'pr_merge', number: 3, method: 'squash' });
  expect(f.send).not.toHaveBeenCalled();
  head = '2'.repeat(40);
  await expect(plan.perform(f.signal, () => {}, false)).rejects.toMatchObject({
    code: 'forge.head_changed',
  });
  expect(f.send.mock.calls.every(([r]) => r.method === 'GET')).toBe(true);
});
it('L20 AC 11: a cached list uses matching validators and stays behind current authorization', async () => {
  let count = 0;
  const f = agentFixture(
    fixture((r) =>
      ++count === 1
        ? Response.json([pull], { headers: { etag: '"once"' } })
        : new Response(null, { status: r.headers.get('if-none-match') === '"once"' ? 304 : 500 }),
    ),
  );
  const action = { kind: 'pr_list', state: 'open' } as const;
  expect((await f.run(action)).output).toMatchObject({ items: [{ number: 3 }] });
  expect((await f.run(action)).output).toMatchObject({ items: [{ number: 3 }] });
  const p = await f.plan(action);
  f.grant.access = 'off';
  await expect(p.perform(f.signal, () => {}, false)).rejects.toThrow();
  expect(f.send).toHaveBeenCalledTimes(2);
});
it('L20 §5.7 / R3031: reject a changed checkout at dispatch and revocation in flight, before returning any content', async () => {
  const f = agentFixture(
    fixture(() => {
      f.grant.access = 'off';
      return Response.json([pull]);
    }),
  );
  const action = { kind: 'pr_list', state: 'open' } as const;
  const p = await f.plan(action);
  f.current.binding = '2'.repeat(40);
  await expect(p.perform(f.signal, () => {}, false)).rejects.toMatchObject({
    code: 'code.hash_stale',
  });
  expect(f.send).not.toHaveBeenCalled();
  await expect(f.run(action)).rejects.toThrow();
  expect(f.db.conn.prepare('select count(*) from forge_objects').pluck().get()).toBe(0);
});
it('L20 §5.8 / R3032: PR creation binds the checked out branch, draft flag, head and requesting agent', async () => {
  const writes: unknown[] = [];
  const f = agentFixture(
    fixture(async (r) => {
      if (r.method === 'GET')
        return Response.json(
          r.url.endsWith('/git/ref/heads/topic')
            ? { object: { sha }, ref: 'refs/heads/topic' }
            : { default_branch: 'main' },
        );
      writes.push(await r.json());
      return Response.json({ ...pull, draft: true, user: { login: 'bob' }, body: 'ready' });
    }),
  );
  const action = {
    kind: 'pr_create',
    head: 'topic',
    base: 'main',
    title: 'topic',
    body: 'ready',
    draft: true,
  } as const;
  await expect(f.plan({ ...action, head: 'other' })).rejects.toThrow();
  expect(f.send).not.toHaveBeenCalled();
  const out = await f.run(action);
  expect(out.blocks).toEqual([{ type: 'pull-request', repoId: f.repoId, number: 3 }]);
  expect(writes).toEqual([
    { head: 'topic', base: 'main', title: 'topic', body: 'ready', draft: true },
  ]);
  expect(f.db.conn.prepare('select agent_id from koda_pulls').pluck().get()).toBe(f.agentId);
});
it('L20 §5.8 / R3032: inline and review publication select only agent input and verify latest head', async () => {
  const writes: unknown[] = [];
  const f = agentFixture(
    fixture(async (r, path) => {
      if (r.method === 'POST') {
        writes.push(await r.json());
        const common = { id: 2, commit_id: sha, user: { login: 'bob' }, body: 'reply' };
        return Response.json(
          path.endsWith('/reviews')
            ? { ...common, state: 'COMMENTED', submitted_at: at }
            : { ...common, path: 'a', line: 1, side: 'RIGHT', created_at: at },
        );
      }
      if (path.endsWith('/files'))
        return Response.json([{ filename: 'a', patch: '@@ -1 +1 @@\n-old\n+new' }]);
      return Response.json(path.endsWith('/pulls') ? [pull] : pull);
    }),
  );
  await f.run({ kind: 'pr_list', state: 'open' });
  await f.run({ kind: 'pr_comment', number: 3, body: 'reply', path: 'a', line: 1 });
  await f.run({ kind: 'pr_review', number: 3, event: 'comment', body: 'reply' });
  expect(writes).toEqual([
    { path: 'a', line: 1, side: 'RIGHT', body: 'reply', commit_id: sha },
    { event: 'COMMENT', body: 'reply', commit_id: sha },
  ]);
});
it('L08 §4.1 / R3033: an accepted CI dispatch with a lost reply stays unknown on replay', async () => {
  let effects = 0;
  const f = agentFixture(
    fixture((r) => {
      if (r.method === 'GET') return Response.json({ object: { sha }, ref: 'refs/heads/topic' });
      effects++;
      throw new TypeError();
    }),
  );
  const action = { kind: 'ci_dispatch', workflow: 'test.yml', ref: 'topic', inputs: {} } as const;
  const p = await f.plan(action);
  for (const again of [false, true])
    await expect(p.perform(f.signal, () => {}, again)).rejects.toMatchObject({
      code: 'run.outcome_unknown',
    });
  expect(effects).toBe(1);
});
it('L16 §5.5 / R3031: no fallback when the selected provider changes, an account reconnects, or the disclosed scopes exclude this API', async () => {
  const f = agentFixture(fixture(() => Response.json([])));
  const p = await f.plan({ kind: 'pr_list', state: 'all' });
  f.db.write(({ conn }) => conn.prepare('update integration_accounts set connected_at=2').run());
  await expect(p.perform(f.signal, () => {}, false)).rejects.toMatchObject({
    code: 'code.hash_stale',
  });
  f.target.host = 'github.company.example';
  expect(f.agent.access('pr_list', f.ctx)).toBeNull();
  f.target.host = 'github.com';
  f.db.write(({ conn }) =>
    conn.prepare("update integration_accounts set granted_scopes='user'").run(),
  );
  expect(f.agent.access('pr_list', f.ctx)).toBeNull();
  f.db.write(({ conn }) =>
    conn.prepare("update integration_accounts set granted_scopes='repo'").run(),
  );
  expect(f.agent.access('pr_list', f.ctx)).toBeTruthy();
  f.target.accountId = f.ids.next('acc');
  expect(f.agent.access('pr_list', f.ctx)).toBeNull();
  expect(f.send).not.toHaveBeenCalled();
});

it('L20 §5.7 / R3033: stale reads stay labelled and a rejected mutation leaves no pending receipt', async () => {
  let status = 200;
  const f = agentFixture(
    fixture((r, p) => {
      if (r.method === 'POST') return new Response(null, { status: 403 });
      if (p.endsWith('/pulls'))
        return status === 200 ? Response.json([pull]) : new Response(null, { status });
      return Response.json(pull);
    }),
  );
  const a = { kind: 'pr_list', state: 'all' } as const;
  await f.run(a);
  status = 503;
  expect((await f.run(a)).output).toMatchObject({
    stale: 'forge.unavailable',
    items: [{ number: 3 }],
  });
  await expect(f.run({ kind: 'pr_comment', number: 3, body: 'text' })).rejects.toMatchObject({
    code: 'integrations.scope_missing',
  });
  expect(
    f.db.conn.prepare("select count(*) from forge_objects where state='pending'").pluck().get(),
  ).toBe(0);
});

it('L08 §5.5 / R3031: cancellation after a read request cannot expose its result or cache it', async () => {
  const controller = new AbortController();
  const f = agentFixture(
    fixture(() => {
      controller.abort();
      return Response.json([pull]);
    }),
  );
  const p = await f.plan({ kind: 'pr_list', state: 'open' });
  await expect(p.perform(controller.signal, () => {}, false)).rejects.toMatchObject({
    code: 'rpc.cancelled',
  });
  expect(f.db.conn.prepare('select count(*) from forge_objects').pluck().get()).toBe(0);
});

it('L20 AC 12, 21: Bitbucket asks even on trusted projects and the accepted merge cannot delete a branch', async () => {
  const writes: unknown[] = [];
  const v = {
    id: 3,
    title: 'Test',
    state: 'OPEN',
    author: { nickname: 'alice' },
    created_on: at,
    updated_on: at,
    source: { branch: { name: 'topic' }, commit: { hash: sha } },
    destination: { branch: { name: 'main', merge_strategies: ['squash'] } },
  };
  const f = agentFixture(
    fixture(async (r, p) => {
      if (p.endsWith('/pullrequests')) return Response.json({ values: [v] });
      if (p.endsWith('/merge')) {
        writes.push(await r.json());
        return Response.json({ state: 'MERGED' });
      }
      if (p.endsWith('/pullrequests/3'))
        return Response.json({ ...v, state: writes.length ? 'MERGED' : 'OPEN' });
      return Response.json({ full_name: 'org/project' });
    }, 'bitbucket'),
  );
  expect(f.agent.access('issue_list', f.ctx)).toBeNull();
  expect(f.agent.access('ci_rerun', f.ctx)).toBeNull();
  await f.run({ kind: 'pr_list', state: 'open' });
  const p = await f.plan({ kind: 'pr_merge', number: 3, method: 'squash' });
  expect(p.grant.askFirst).toBe(true);
  expect(p.nonAtomicHead).toContain(sha);
  await p.perform(f.signal, () => {}, false);
  expect(writes).toEqual([{ merge_strategy: 'squash', close_source_branch: false }]);
});

it('L20 §5.8 / R3032: GitLab agent submits only its own review, and resolves a discussion under a unique pull', async () => {
  const writes: unknown[] = [];
  const mr = {
    iid: 3,
    sha,
    title: 'MR',
    state: 'opened',
    author: { username: 'alice' },
    source_branch: 'topic',
    target_branch: 'main',
    created_at: at,
    updated_at: at,
  };
  const root = { id: 5, body: 'question', author: { username: 'alice' }, created_at: at };
  const f = agentFixture(
    fixture(async (r, p) => {
      if (p.endsWith('/version')) return Response.json({ version: '19.7.1' });
      if (p.endsWith('/discussions')) return Response.json([{ id: 'thread', notes: [root] }]);
      if (p.endsWith('/merge_requests/3')) return Response.json(mr);
      if (p.endsWith('/approvals')) return Response.json({ approved: false });
      if (r.method === 'POST') {
        writes.push(await r.json());
        if (p.endsWith('/bulk_publish'))
          return Response.json({ reviewer_state: 'requested_changes' });
        if (p.endsWith('/discussions/thread/notes'))
          return Response.json({ ...root, id: 6, body: 'answer', author: { username: 'bob' } });
      }
      return Response.json({});
    }, 'gitlab'),
  );
  await f.run({ kind: 'pr_get', number: 3 });
  await expect(
    f.plan({ kind: 'pr_reply', thread_id: 'missing', body: 'answer' }),
  ).rejects.toMatchObject({ code: 'forge.not_found' });
  await f.run({ kind: 'pr_reply', thread_id: 'thread', body: 'answer' });
  await f.run({ kind: 'pr_review', number: 3, event: 'request-changes', body: 'my note' });
  expect(writes).toEqual([
    { body: 'answer' },
    { ids: [], reviewer_state: 'requested_changes', note: 'my note' },
  ]);
});

it.each(['github', 'gitlab'] as const)(
  'L20 §5.10 / R3032: %s issues map labels, typed results, comments and closure to the requested endpoint',
  async (provider) => {
    const gl = provider === 'gitlab';
    const labels = [{ name: 'bug', color: '#008800' }];
    const v = {
      ...(gl
        ? { iid: 7, description: 'help', author: { username: 'bob' } }
        : { number: 7, body: 'help', user: { login: 'bob' } }),
      title: 'Issue',
      state: gl ? 'opened' : 'open',
      created_at: at,
      updated_at: at,
      labels: gl ? ['bug'] : labels,
    };
    const writes: unknown[] = [];
    const f = agentFixture(
      fixture(async (r, p) => {
        if (r.method !== 'GET') writes.push([r.method, await r.json()]);
        if (p.endsWith('/labels')) return Response.json(labels);
        if (p.endsWith('/issues'))
          return Response.json(r.method === 'GET' ? [v, { ...v, number: 8, pull_request: {} }] : v);
        if (p.endsWith('/issues/7'))
          return Response.json({ ...v, state: r.method === 'GET' ? v.state : 'closed' });
        if (p.endsWith(gl ? '/notes' : '/comments'))
          return Response.json(
            r.method === 'GET'
              ? []
              : { id: 4, created_at: at, user: { login: 'bob' }, body: 'reply' },
          );
        return new Response(null, { status: 404 });
      }, provider),
    );
    const block = { type: 'issue', repoId: f.repoId, number: 7 };
    expect((await f.run({ kind: 'issue_list', state: 'open', labels: ['bug'] })).blocks).toEqual([
      block,
    ]);
    expect((await f.run({ kind: 'issue_get', number: 7 })).blocks).toEqual([block]);
    await f.run({ kind: 'issue_create', title: 'Issue', body: 'help', labels: ['bug'] });
    await f.run({ kind: 'issue_comment', number: 7, body: 'reply' });
    await f.run({ kind: 'issue_close', number: 7 });
    expect(writes).toEqual([
      [
        'POST',
        gl
          ? { title: 'Issue', description: 'help', labels: 'bug' }
          : { title: 'Issue', body: 'help', labels: ['bug'] },
      ],
      ['POST', { body: 'reply' }],
      gl ? ['PUT', { state_event: 'close' }] : ['PATCH', { state: 'closed' }],
    ]);
  },
);
it('L08 §4.1 / R3033: silently dropped issue labels remain unknown and cannot be sent twice', async () => {
  const f = agentFixture(
    fixture(() => Response.json({ ...pull, user: { login: 'bob' }, labels: [] })),
  );
  const action = { kind: 'issue_create', title: 'topic', body: '', labels: ['missing'] } as const;
  for (let i = 0; i < 2; i++)
    await expect(f.run({ ...action, labels: [...action.labels] })).rejects.toMatchObject({
      code: 'run.outcome_unknown',
    });
  expect(f.send).toHaveBeenCalledTimes(1);
});
it('L20 §5.9 / R3032: run identity and attempt are stable across job logs, reruns and cancellation', async () => {
  let active = false,
    attempt = 1;
  const job = { id: 9, name: 'build', status: 'completed', conclusion: 'failure' };
  const writes: string[] = [];
  const f = agentFixture(
    fixture((r, p) => {
      const v = {
        id: 1,
        name: 'CI',
        head_sha: sha,
        head_branch: 'topic',
        head_commit: { message: 'title' },
        event: 'push',
        run_attempt: attempt,
        status: active ? 'in_progress' : 'completed',
        conclusion: active ? null : 'failure',
        created_at: at,
      };
      if (p.endsWith('/runs')) return Response.json({ workflow_runs: [v] });
      if (p.endsWith('/runs/1')) return Response.json(v);
      if (p.endsWith('/jobs')) return Response.json({ jobs: [job] });
      if (p.endsWith('/jobs/9')) return Response.json(job);
      if (p.endsWith('/logs')) return new Response('build failed');
      if (r.method === 'POST') writes.push(p);
      return new Response(null, { status: 202 });
    }),
  );
  const list = { kind: 'ci_list', ref: 'topic' } as const;
  const card = { type: 'ci', repoId: f.repoId, pipelineId: '1' };
  expect((await f.run(list)).blocks).toEqual([card]);
  const logs = { kind: 'ci_logs', pipeline_id: '1' } as const;
  await expect(f.run({ ...logs, job_id: '2' })).rejects.toMatchObject({
    code: 'forge.log_unavailable',
  });
  expect(await f.run(logs)).toMatchObject({
    output: { jobs: [{ log: 'build failed' }] },
    blocks: [card],
  });
  const rerun = { kind: 'ci_rerun', pipeline_id: '1', failed_only: true } as const;
  const p = await f.plan(rerun);
  attempt = 2;
  await expect(p.perform(f.signal, () => {}, false)).rejects.toMatchObject({
    code: 'forge.head_changed',
  });
  expect(writes).toHaveLength(0);
  await f.run(rerun);
  await f.run({ ...rerun, failed_only: false });
  active = true;
  await f.run(list);
  await f.run({ kind: 'ci_cancel', pipeline_id: '1' });
  expect(writes).toEqual(
    ['rerun-failed-jobs', 'rerun', 'cancel'].map((s) => '/repos/org/project/actions/runs/1/' + s),
  );
});
it('L20 §5.8 / R3032: denied branch protection and a disabled merge method never fall back to an alternate method', async () => {
  let allowed = true;
  const writes: unknown[] = [];
  const f = agentFixture(
    fixture(async (r, path) => {
      if (path.endsWith('/pulls')) return Response.json([pull]);
      if (path.endsWith('/pulls/3')) return Response.json(pull);
      if (path.endsWith('/merge')) {
        writes.push(await r.json());
        return new Response(null, { status: 405 });
      }
      return Response.json({ allow_squash_merge: allowed, allow_merge_commit: true });
    }),
  );
  await f.run({ kind: 'pr_list', state: 'open' });
  const action = { kind: 'pr_merge', number: 3, method: 'squash' } as const;
  await expect(f.run(action)).rejects.toMatchObject({ code: 'forge.not_mergeable' });
  allowed = false;
  await expect(f.run(action)).rejects.toMatchObject({ code: 'forge.method_not_allowed' });
  expect(writes).toEqual([{ sha, merge_method: 'squash' }]);
});
it('L20 §5.8 / R3032: a pull diff spans a single head and a dispatch cannot use a different pushed revision', async () => {
  let head = sha;
  const f = agentFixture(
    fixture((_r, path) => {
      if (path.endsWith('/files')) {
        head = '3'.repeat(40);
        return Response.json([{ filename: 'x', patch: '@@ -1 +1 @@\n-old\n+new' }]);
      }
      if (path.endsWith('/git/ref/heads/topic'))
        return Response.json({ ref: 'refs/heads/topic', object: { sha: head } });
      return Response.json({ ...pull, head: { ...pull.head, sha: head } });
    }),
  );
  await expect(f.run({ kind: 'pr_diff', number: 3 })).rejects.toMatchObject({
    code: 'forge.head_changed',
  });
  await expect(
    f.run({ kind: 'ci_dispatch', ref: 'topic', workflow: 'build.yml', inputs: {} }),
  ).rejects.toMatchObject({ code: 'forge.head_changed' });
  expect(f.send.mock.calls.every(([r]) => r.method === 'GET')).toBe(true);
});
it('L20 §5.7 / R3033: recover the unique matching pull after losing the create reply, with one write', async () => {
  let effects = 0;
  const f = agentFixture(
    fixture((r, path) => {
      if (r.method === 'POST') {
        effects++;
        throw new TypeError();
      }
      if (path.endsWith('/git/ref/heads/topic'))
        return Response.json({ ref: 'refs/heads/topic', object: { sha } });
      if (path.endsWith('/pulls'))
        return Response.json([
          {
            ...pull,
            user: { login: 'bob' },
            created_at: '2040-01-01T00:00:00Z',
            updated_at: '2040-01-01T00:00:00Z',
          },
        ]);
      return Response.json({ default_branch: 'main' });
    }),
  );
  const p = await f.plan({
    kind: 'pr_create',
    title: 'topic',
    head: 'topic',
    base: 'main',
    body: '',
    draft: false,
  });
  await expect(p.perform(f.signal, () => {}, false)).rejects.toMatchObject({
    code: 'run.outcome_unknown',
  });
  expect(await p.perform(f.signal, () => {}, true)).toMatchObject({
    blocks: [{ type: 'pull-request', repoId: f.repoId, number: 3 }],
  });
  expect(effects).toBe(1);
});
function gitLabJobs() {
  const p = {
    id: 7,
    name: 'build',
    ref: 'topic',
    sha,
    source: 'push',
    status: 'failed',
    created_at: at,
    updated_at: at,
  };
  const failed = {
    id: 9,
    name: 'build',
    stage: 'test',
    status: 'failed',
    pipeline: { id: p.id, sha },
  };
  const cancelled = { ...failed, id: 10, name: 'tests', status: 'canceled' };
  const passed = { ...failed, id: 11, name: 'deploy', status: 'success' };
  const current: { job: unknown } = { job: failed };
  const posts: string[] = [];
  const traces: string[] = [];
  const f = agentFixture(
    fixture((req, path) => {
      if (req.method === 'POST') {
        posts.push(path);
        return Response.json({ ...failed, id: 15, status: 'pending' });
      }
      if (path.endsWith('/pipelines')) return Response.json([p]);
      if (path.endsWith('/pipelines/7')) return Response.json(p);
      if (path.endsWith('/pipelines/7/jobs')) return Response.json([failed, cancelled, passed]);
      if (path.endsWith('/jobs/9')) return Response.json(current.job);
      if (path.endsWith('/jobs/9/trace')) {
        traces.push(path);
        return new Response('build failed');
      }
      if (path.endsWith('/commits/' + sha)) return Response.json({ message: 'ready' });
      return Response.json({ path_with_namespace: 'org/project' });
    }, 'gitlab'),
  );
  return { f, current, failed, posts, traces };
}
it('L20 §5.9 / R3040: verify the GitLab job parent and commit before reading its trace', async () => {
  const { f, current, failed, traces } = gitLabJobs();
  const action = { kind: 'ci_logs', pipeline_id: '7', job_id: '9' } as const;
  for (const pipeline of [{ id: 3, sha }, { id: 7, sha: '2'.repeat(40) }, undefined]) {
    current.job = { ...failed, pipeline };
    await expect(f.run(action)).rejects.toMatchObject({ code: 'forge.log_unavailable' });
  }
  current.job = { ...failed, head_sha: '2'.repeat(40) };
  await expect(f.run(action)).rejects.toMatchObject({ code: 'forge.log_unavailable' });
  expect(traces).toHaveLength(0);
  current.job = failed;
  await expect(f.run(action)).resolves.toMatchObject({
    output: { jobs: [{ id: '9', log: 'build failed' }] },
  });
  expect(traces).toHaveLength(1);
});
it('L20 §5.9 / R3037: GitLab failed-only retries recheck each selected job and reject unsupported wider effects', async () => {
  const { f, current, failed, posts } = gitLabJobs();
  current.job = { ...failed, status: 'success' };
  await f.run({ kind: 'ci_list' });
  const action = { kind: 'ci_rerun', pipeline_id: '7', failed_only: true } as const;
  await expect(f.run({ ...action, failed_only: false })).rejects.toMatchObject({
    code: 'forge.action_unsupported',
  });
  await expect(f.run(action)).rejects.toMatchObject({ code: 'forge.head_changed' });
  current.job = { ...failed, pipeline: { id: 4, sha } };
  await expect(f.run(action)).rejects.toMatchObject({ code: 'forge.head_changed' });
  expect(posts).toHaveLength(0);
  current.job = failed;
  await expect(f.run(action)).resolves.toMatchObject({ output: { accepted: true } });
  expect(posts).toEqual([expect.stringMatching(/\/jobs\/9\/retry$/)]);
});
it('L08 §4.1 / R3039: equivalent inputs cannot submit an uncertain workflow or issue twice', async () => {
  const effects: string[] = [];
  const f = agentFixture(
    fixture((r, path) => {
      if (r.method === 'GET') return Response.json({ object: { sha }, ref: 'refs/heads/topic' });
      effects.push(path);
      throw new TypeError('lost after acceptance');
    }),
  );
  const dispatch = { kind: 'ci_dispatch', workflow: 'build.yml', ref: 'topic' } as const;
  for (const inputs of [
    { region: 'test', dry: true },
    { dry: true, region: 'test' },
  ]) {
    await expect(f.run({ ...dispatch, inputs })).rejects.toMatchObject({
      code: 'run.outcome_unknown',
    });
  }
  const issue = { kind: 'issue_create', title: 'topic', body: 'test' } as const;
  for (const labels of [
    ['red', 'blue'],
    ['blue', 'red', 'blue'],
  ]) {
    await expect(f.run({ ...issue, labels })).rejects.toMatchObject({
      code: 'run.outcome_unknown',
    });
  }
  expect(effects).toEqual([
    '/repos/org/project/actions/workflows/build.yml/dispatches',
    '/repos/org/project/issues',
  ]);
});
it('R3039: a prepared dispatch uses the approved workflow and parameters after the caller changes its input', async () => {
  const posts: unknown[] = [];
  const f = agentFixture(
    fixture(async (r, path) => {
      if (r.method === 'GET') return Response.json({ object: { sha }, ref: 'refs/heads/topic' });
      posts.push({ path, body: await r.json() });
      return new Response(null, { status: 204 });
    }),
  );
  const input = {
    kind: 'ci_dispatch' as const,
    workflow: 'check.yml',
    ref: 'topic',
    inputs: { dry: true },
  };
  const plan = await f.plan(input);
  input.workflow = 'different.yml';
  input.inputs.dry = false;
  await plan.perform(f.signal, () => {}, false);
  expect(posts).toEqual([
    {
      path: '/repos/org/project/actions/workflows/check.yml/dispatches',
      body: { ref: 'topic', inputs: { dry: true } },
    },
  ]);
});
