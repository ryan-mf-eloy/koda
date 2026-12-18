import { rename, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { panelCheckouts } from './panel-fixture';

const checkout = panelCheckouts(migratedTestDb);

describe.each(['sha1', 'sha256'] as const)('L20 §5.5, §8 / AC 1: live %s panel', (format) => {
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
});
