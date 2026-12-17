import { lstat } from 'node:fs/promises';
import { describe, expect, it, vi, onTestFinished } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import { fixture, setup, caller } from './fixture';
import { createProjects } from './index';
import { maintenance } from './maintenance';
import { catalog } from './catalog';
import { prune } from './checkpoints';

it.each(['sha1', 'sha256'] as const)(
  'L20 AC 25 / L20 AC 26: %s reconfirmation gates background fetch and private refs expire',
  async (format) => {
    const t = migratedTestDb();
    const { deps, git } = await fixture(t, format);
    const p = createProjects(deps);
    onTestFinished(async () => {
      await p.close();
      t.close();
    });
    const { value } = await p.service.addProject({ path: 'a'.repeat(22) }, caller);
    const repoId = value.id;
    const preview = await p.service.getRepo({ repoId, preview: true }, caller);
    await p.service.trustProject({ repoId, reviewHash: preview.preview?.reviewHash ?? '' }, caller);
    const w = p.access.primary(repoId);
    const cp = await p.access.createCheckpoint(w.worktreeId, {
      sessionId: t.ids.next('ses'),
      label: 'run-start',
    });
    await p.close();
    t.clock.advance(31 * 86400000);
    const signal = new AbortController().signal;
    await prune(deps, w, signal);
    expect(await git('for-each-ref', '--format=%(refname)', 'refs/koda')).not.toContain(cp.ref);
    const fetch = vi.spyOn(p.service, 'fetch');
    deps.git.inspect = async () => ({ entries: [], gitConfigHash: 'f'.repeat(64) });
    const run = vi.spyOn(deps.git, 'run');
    await maintenance(deps, catalog(deps), p.service, signal);
    expect(fetch).toHaveBeenCalled();
    expect(run.mock.calls.some(([input]) => input.transfer)).toBe(false);
  },
);

describe.each(['sha1', 'sha256'] as const)('%s recovery', (format) => {
  it('L20 §4.2: a listed checkout recovers from a torn add while interrupted setup fails without replay', async ({
    onTestFinished,
  }) => {
    const { p, t, deps, api, repoId, scripts } = await setup(
      migratedTestDb(),
      format,
      onTestFinished,
    );
    const { value } = await api.createWorktree({ repoId, from: { ref: 'main' } }, caller);
    const primary = p.access.primary(repoId).worktreeId;
    await p.close();
    t.db.write((tx) => {
      tx.conn.prepare("update worktrees set state='creating' where id=?").run(value.id);
      tx.conn
        .prepare("update worktrees set state='setup',setup_state='running' where id=?")
        .run(primary);
    });
    const reopened = createProjects(deps);
    try {
      const repo = await reopened.service.getRepo({ repoId }, caller);
      expect(repo.worktrees).toContainEqual(
        expect.objectContaining({ id: value.id, state: 'ready' }),
      );
      expect(repo.worktrees).toContainEqual(
        expect.objectContaining({ id: primary, state: 'ready', setupState: 'failed' }),
      );
      expect(scripts).toEqual([]);
    } finally {
      await reopened.close();
    }
  });
  it('L20 §5.4: cleanup warns before deleting and the final check protects a busy terminal', async ({
    onTestFinished,
  }) => {
    const { p, t, deps, api, repoId } = await setup(migratedTestDb(), format, onTestFinished);
    const { value } = await api.createWorktree({ repoId, from: { ref: 'main' } }, caller);
    const worktreeId = value.id;
    const dir = p.access.resolve(worktreeId).root;
    await p.close();
    deps.settings.get = (key) => (key === 'git.autoCleanupWorktrees' ? '1d' : 'off');
    t.db.write((tx) =>
      tx.conn
        .prepare(
          "insert into forge_objects(repo_id,kind,key,state,sort_at,payload_json,fetched_at) values(?,'pull','1','merged',?,?,?)",
        )
        .run(repoId, t.clock.now(), JSON.stringify({ sourceBranch: value.branch }), t.clock.now()),
    );
    const cycle = () => maintenance(deps, catalog(deps), api, new AbortController().signal, false);
    t.clock.advance(86400000);
    await cycle();
    expect(
      t.db.conn
        .prepare("select count(*) from events where name='worktree.cleanup_scheduled'")
        .pluck()
        .get(),
    ).toBe(1);
    expect(p.access.resolve(worktreeId).root).toBe(dir);
    const terminal = t.ids.next('trm');
    t.db.write((tx) =>
      tx.conn
        .prepare(
          "insert into terminals(id,worktree_id,title,cwd,shell,kind,state,cols,rows,created_at) values(?,?,'Busy',?,'sh','user','running',80,24,?)",
        )
        .run(terminal, worktreeId, dir, t.clock.now()),
    );
    t.clock.advance(86400000);
    await cycle();
    expect(p.access.resolve(worktreeId).root).toBe(dir);
    t.db.write((tx) =>
      tx.conn.prepare("update terminals set state='exited' where id=?").run(terminal),
    );
    await cycle();
    await expect(lstat(dir)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
