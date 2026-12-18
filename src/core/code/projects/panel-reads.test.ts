import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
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
    const { git, file, root, refresh, diff, deps } = await checkout(format, onTestFinished);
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
    const allowed = deps.allowed;
    deps.allowed = (path) => path !== file && allowed(path);
    await expect(diff(name, true)).rejects.toMatchObject({ code: 'code.path_denied' });
    expect(await readFile(index)).toEqual(before);
  });

  it('counts binary changes as zero and resolves conflicts against HEAD', async ({
    onTestFinished,
  }) => {
    const { git, file, refresh, diff, totals } = await checkout(format, onTestFinished);
    await writeFile(file, Buffer.from([0, 1, 2]));
    expect((await refresh()).changes).toMatchObject([{ status: 'modified', added: 0, removed: 0 }]);
    expect(await diff('a.md')).toMatchObject({ binary: true, hunks: [] });
    await git('switch', '-c', 'other');
    await writeFile(file, 'other\n');
    await git('commit', '-am', 'other');
    await git('switch', 'main');
    await writeFile(file, 'main\n');
    await git('commit', '-am', 'main');
    await expect(git('merge', '--no-commit', 'other')).rejects.toThrow('exit 1');
    expect((await refresh()).changes).toMatchObject([{ status: 'conflicted', staged: false }]);
    const [added, removed] = (await git('diff', '--numstat', 'HEAD', '--')).split('\t');
    expect(totals()).toEqual({ added: Number(added), removed: Number(removed) });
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

  it('refreshes the column and counts when a file is staged during the read', async ({
    onTestFinished,
  }) => {
    const { git, file, refresh, deps, totals } = await checkout(format, onTestFinished);
    await writeFile(file, 'first\nsecond\n');
    const run = deps.git.run;
    let moved = false,
      counts = 0;
    deps.git.run = async (input) => {
      if (input.argv.includes('--numstat')) counts++;
      const result = await run(input);
      if (!moved && input.argv[0] === 'status') {
        moved = true;
        await git('add', '--', 'a.md');
      }
      return result;
    };
    const state = await refresh();
    expect(moved).toBe(true);
    expect(state.changes).toMatchObject([{ path: 'a.md', staged: true, added: 2, removed: 1 }]);
    expect(totals()).toEqual({ added: 2, removed: 1 });
    counts = 0;
    expect((await refresh()).changes).toEqual(state.changes);
    expect(counts).toBe(1);
    expect(await git('diff', '--numstat', 'HEAD', '--')).toBe('2\t1\ta.md');
  });

  it('fails closed after a second HEAD move without publishing partial state', async ({
    onTestFinished,
  }) => {
    const { git, file, refresh, deps, totals, t } = await checkout(format, onTestFinished);
    await writeFile(file, 'first\nsecond\n');
    const initial = t.feed.head(),
      before = totals(),
      run = deps.git.run;
    let moves = 0;
    deps.git.run = async (input) => {
      const result = await run(input);
      if (input.argv[0] === 'status' && moves < 2)
        await git('commit', '--allow-empty', '-m', 'outside ' + ++moves);
      return result;
    };
    await expect(refresh()).rejects.toMatchObject({ code: 'code.hash_stale' });
    expect(moves).toBe(2);
    expect(t.feed.head()).toBe(initial);
    expect(totals()).toEqual(before);
    expect((await refresh()).changes).toMatchObject([{ path: 'a.md', added: 2, removed: 1 }]);
  });

  it('confines the requested file before either read and waits for both before returning a failure', async ({
    onTestFinished,
  }) => {
    const { file, diff, deps } = await checkout(format, onTestFinished);
    await writeFile(file, 'changed\n');
    const allowed = deps.allowed;
    deps.allowed = (path) => path !== file && allowed(path);
    let listing = false,
      patch = false,
      finished = false;
    const run = deps.git.run;
    deps.git.run = async (input) => {
      if (input.argv[0] === 'status') {
        listing = true;
        throw new Error('listing failed');
      }
      patch = true;
      try {
        return await run(input);
      } finally {
        finished = true;
      }
    };
    await expect(diff('a.md')).rejects.toMatchObject({ code: 'code.path_denied' });
    expect(listing || patch).toBe(false);
    deps.allowed = allowed;
    await expect(diff('a.md')).rejects.toThrow('listing failed');
    expect(listing && patch && finished).toBe(true);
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

  it('rejects a working patch if an editor replaces the file during the lookup', async ({
    onTestFinished,
  }) => {
    const { file, diff, deps } = await checkout(format, onTestFinished);
    await writeFile(file, 'before\n');
    await writeFile(file + '.new', 'latest\n');
    const run = deps.git.run;
    let release = () => {};
    const replaced = new Promise<void>((resolve) => {
      release = resolve;
    });
    deps.git.run = async (input) => {
      if (input.argv[0] === 'status') await replaced;
      const result = await run(input);
      if (input.argv[0] === 'diff') {
        await rename(file + '.new', file);
        release();
      }
      return result;
    };
    await expect(diff('a.md')).rejects.toMatchObject({ code: 'code.hash_stale' });
    deps.git.run = run;
    expect((await diff('a.md')).hunks[0]?.lines).toContainEqual(
      expect.objectContaining({ kind: 'add', content: 'latest' }),
    );
  });

  it('runs only one porcelain command when the panel and a file refresh together', async ({
    onTestFinished,
  }) => {
    const { file, refresh, diff, deps } = await checkout(format, onTestFinished);
    await writeFile(file, 'changed\n');
    const run = deps.git.run;
    let active = 0,
      peak = 0,
      release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    deps.git.run = async (input) => {
      if (input.argv[0] !== 'status') {
        release();
        return run(input);
      }
      peak = Math.max(peak, ++active);
      try {
        if (active > 1) release();
        await gate;
        return await run(input);
      } finally {
        active--;
      }
    };
    const panel = refresh();
    await vi.waitFor(() => expect(active).toBe(1));
    const [state, patch] = await Promise.all([panel, diff('a.md')]);
    expect(state.changes[0]?.added).toBe(1);
    expect(patch.added).toBe(1);
    expect(peak).toBe(1);
  });
});
