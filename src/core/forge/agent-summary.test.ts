import { expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../db/testing';
import { at, caller, setup, sha } from './fixture';
import { agentFixture } from './agent-fixture';

const fixture = setup(migratedTestDb, seedToolRun);
it.each(['summary', 'new-head', 'new-target', 'empty-detail'])(
  'R4025: preserve scoped GitLab discussion and checks only across a matching summary (%s)',
  async (refresh) => {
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
    const threads = ['thread', 'second', 'third', 'fourth'].map((id, index) => ({
      id,
      notes: [{ ...root, id: root.id + index }],
    }));
    const writes: unknown[] = [];
    let empty = false;
    const f = agentFixture(
      fixture(async (r, p) => {
        if (p.endsWith('/merge_requests')) return Response.json([mr]);
        if (p.endsWith('/merge_requests/3'))
          return Response.json({ ...mr, head_pipeline: { id: 7, sha } });
        if (p.endsWith('/pipelines/7/jobs'))
          return Response.json(empty ? [] : [{ id: 9, name: 'test', status: 'failed' }]);
        if (p.endsWith('/discussions')) return Response.json(empty ? [] : threads);
        if (p.endsWith('/approvals')) return Response.json({ approved: true });
        if (r.method === 'POST' && p.endsWith('/discussions/thread/notes')) {
          writes.push(await r.json());
          return Response.json({ ...root, id: 10, body: 'answer', author: { username: 'bob' } });
        }
        return Response.json({});
      }, 'gitlab'),
    );
    await f.run({ kind: 'pr_get', number: 3 });
    if (refresh === 'new-head') mr.sha = '3'.repeat(40);
    if (refresh === 'new-target') mr.target_branch = 'stable';
    if (refresh === 'empty-detail') {
      empty = true;
      await f.run({ kind: 'pr_get', number: 3 });
    } else {
      const listed = await f.run({ kind: 'pr_list', state: 'open' });
      if (refresh === 'summary')
        expect(listed.output).toMatchObject({
          items: [
            {
              commentCount: 4,
              comments: [{ threadId: 'second' }, { threadId: 'third' }, { threadId: 'fourth' }],
              checks: [{ id: '9' }],
            },
          ],
        });
    }
    const checks = (await f.service.listPulls({ ...f.list, state: 'all', cacheOnly: true }, caller))
      .items[0]?.checks;
    const reply = await f
      .run({ kind: 'pr_reply', thread_id: 'thread', body: 'answer' })
      .catch((e: unknown) => e);
    if (refresh === 'summary') {
      expect(reply).toMatchObject({ output: { accepted: true } });
      expect(writes).toEqual([{ body: 'answer' }]);
      expect(checks).toMatchObject([{ id: '9', status: 'failure' }]);
    } else {
      expect(reply).toMatchObject({ code: 'forge.not_found' });
      expect(writes).toHaveLength(0);
      expect(checks).toEqual([]);
    }
  },
);
