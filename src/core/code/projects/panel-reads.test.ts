import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import type { ObjectFormat } from '../ports';
import { caller, setup } from './fixture';

async function checkout(format: ObjectFormat, finish: Parameters<typeof setup>[2]) {
  const f = await setup(migratedTestDb(), format, finish);
  await f.git('add', '--', '.koda');
  await f.git('commit', '-m', 'project');
  const { worktreeId } = f.p.access.primary(f.repoId);
  const totals = () =>
    f.t.db.conn.prepare('select added,removed from worktrees where id=?').get(worktreeId);
  const refresh = (signal?: AbortSignal) =>
    f.api.sourceControl({ worktreeId }, { ...caller, ...(signal ? { signal } : {}) });
  const diff = (path: string, staged = false) => f.api.diff({ worktreeId, path, staged }, caller);
  return { ...f, file: join(f.root, 'a.md'), refresh, diff, totals };
}

describe.each(['sha1', 'sha256'] as const)('L20 §5.5, §8 / AC 1: live %s panel', (format) => {
  it('reads a single working delta at the base, separates a mixed index and notices an external ref update', async ({
    onTestFinished,
  }) => {
    const { git, file, refresh, totals, deps } = await checkout(format, onTestFinished);
    const start = await git('rev-parse', 'HEAD');
    const run = deps.git.run;
    let numstats = 0;
    deps.git.run = async (input) => {
      if (input.argv.includes('--numstat')) numstats++;
      return run(input);
    };
    await writeFile(file, 'one\ntwo\n');
    expect((await refresh()).changes).toMatchObject([
      { path: 'a.md', added: 2, removed: 1, staged: false },
    ]);
    expect(totals()).toEqual({ added: 2, removed: 1 });
    expect.soft(numstats).toBe(1);

    await git('add', '--', 'a.md');
    await writeFile(file, 'three\n');
    expect((await refresh()).changes).toMatchObject([
      { path: 'a.md', added: 2, removed: 1, staged: true },
      { path: 'a.md', added: 1, removed: 2, staged: false },
    ]);
    expect(totals()).toEqual({ added: 1, removed: 1 });
    await git('commit', '-m', 'outside');
    const head = await git('rev-parse', 'HEAD');
    expect((await refresh()).ahead).toBe(0);
    expect(totals()).toEqual({ added: 1, removed: 2 });
    await git('update-ref', 'refs/remotes/origin/main', start);
    const observed = await refresh();
    expect(observed).toMatchObject({ ahead: 1, behind: 0 });
    expect(observed.recentCommits.map((c) => c.sha).slice(0, 2)).toEqual([head, start]);
    expect(observed.changes).toMatchObject([{ added: 1, removed: 2, staged: false }]);
    expect(totals()).toEqual({ added: 1, removed: 1 });
    await git('update-ref', 'refs/remotes/origin/main', head);
    expect((await refresh()).ahead).toBe(0);
    expect(totals()).toEqual({ added: 1, removed: 2 });
  });

  it('keeps deleted and untracked paths separate from a subsequent staged rename and same-size edits', async ({
    onTestFinished,
  }) => {
    const { git, file, root, refresh, diff } = await checkout(format, onTestFinished);
    const name = 'new name.md',
      next = join(root, name);
    await rename(file, next);
    expect((await refresh()).changes).toMatchObject([
      { path: 'a.md', status: 'deleted', staged: false },
      { path: name, status: 'untracked', staged: false, added: 1 },
    ]);
    expect(await diff('a.md')).toMatchObject({ status: 'deleted', removed: 1 });
    expect(await diff(name)).toMatchObject({ status: 'added', added: 1 });
    await git('add', '-A', '--', '.');
    const index = join(root, '.git/index'),
      before = await readFile(index);
    await writeFile(next, 'line\n');
    expect(await diff(name, true)).toMatchObject({ status: 'renamed', previousPath: 'a.md' });
    await expect(diff('a.md', true)).rejects.toMatchObject({ code: 'git.path_not_changed' });
    expect(await diff(name)).toMatchObject({
      status: 'modified',
      previousPath: 'a.md',
      added: 1,
      removed: 1,
    });
    await writeFile(next, 'FAKE_TOKEN\n');
    const read = await diff(name);
    expect(JSON.stringify(read)).not.toContain('FAKE_TOKEN');
    expect(read.hunks[0]?.lines).toContainEqual(
      expect.objectContaining({ kind: 'add', content: '***' }),
    );
    await writeFile(next, 'public.txt\n');
    expect((await diff(name)).hunks[0]?.lines).toContainEqual(
      expect.objectContaining({ kind: 'add', content: 'public.txt' }),
    );
    expect(await readFile(index)).toEqual(before);
  });

  it('reads again when an external commit lands after porcelain and before history', async ({
    onTestFinished,
  }) => {
    const { git, file, refresh, deps, totals } = await checkout(format, onTestFinished);
    const run = deps.git.run;
    await writeFile(file, 'incoming\n');
    let moved = false;
    deps.git.run = async (input) => {
      const result = await run(input);
      if (!moved && input.argv[0] === 'status') {
        moved = true;
        await git('commit', '-am', 'outside');
      }
      return result;
    };
    const state = await refresh();
    expect(moved).toBe(true);
    expect(state.recentCommits[0]?.sha).toBe(await git('rev-parse', 'HEAD'));
    expect(state.changes).toEqual([]);
    expect(totals()).toEqual({ added: 0, removed: 0 });
  });

  it('publishes no partial counts on cancellation', async ({ onTestFinished }) => {
    const { file, refresh, deps, totals, t } = await checkout(format, onTestFinished);
    const run = deps.git.run,
      stop = new AbortController();
    await writeFile(file, 'cancelled\n');
    const initial = t.feed.head(),
      before = totals();
    deps.git.run = async (input) => {
      const result = await run(input);
      if (input.argv.includes('--numstat')) stop.abort();
      return result;
    };
    await expect(refresh(stop.signal)).rejects.toBeTruthy();
    expect(stop.signal.aborted).toBe(true);
    expect(t.feed.head()).toBe(initial);
    expect(totals()).toEqual(before);
    expect((await refresh()).changes).toMatchObject([{ path: 'a.md', added: 1, removed: 1 }]);
  });
});
