import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { migratedTestDb, seedToolRun } from '../../db/testing';
import { gitFixture } from '../testing';
import { createForge } from '../../forge';
import { idSchema } from '@koda/contracts/schemas/ids';
import { KodaError } from '../../kernel';
import { createProjectGit, type ProjectGitDeps } from '../git';
import { fixture, caller } from './fixture';
import { createProjects } from './index';
import type { GitToolAction, ObjectFormat } from '../ports';

async function project(
  format: ObjectFormat,
  onTestFinished: (cb: () => Promise<void>) => void,
  options: { programs?: boolean; separatePushUrl?: boolean } = {},
) {
  const t = migratedTestDb();
  const f = await fixture(t, format);
  const { d: original } = await gitFixture(t, {
    PATH: process.env.PATH,
    HOME: t.dir,
    USERPROFILE: t.dir,
    XDG_CONFIG_HOME: t.dir,
    SystemRoot: process.env.SystemRoot,
    WINDIR: process.env.WINDIR,
    PATHEXT: process.env.PATHEXT,
  });
  const d: ProjectGitDeps = {
    ...original,
    authorize: async () => ({ host: 'forge.invalid', port: 443, address: '8.8.8.8' }),
  };
  const sandboxed: string[][] = [];
  const calls: string[][] = [];
  const transfers: string[][] = [];
  const peer = {
    response: '',
    code: 0,
    protected: undefined as boolean | undefined,
    lookups: 0,
    allowed: true,
  };
  function reply(body: string, exitCode = 0) {
    return {
      pid: 1,
      pgid: 1,
      output: (async function* () {
        yield Buffer.from(body);
      })(),
      exited: Promise.resolve({ exitCode, signal: null }),
      kill() {},
      write() {},
      endInput() {},
    };
  }
  const exec = d.workspace.exec;
  d.workspace.exec = async (file, argv, options) => {
    calls.push([...argv]);
    if (options.sandboxed) {
      sandboxed.push([...argv]);
      throw new KodaError('guardrail.denied');
    }
    if (argv.includes('help')) return reply('http.curloptResolve\n');
    if (options.env.GIT_ALLOW_PROTOCOL) {
      transfers.push([...argv]);
      return reply(peer.response, peer.code);
    }
    return exec(file, argv, options);
  };
  const { deps, root } = f;
  const config = join(root, '.git/config');
  await appendFile(config, '\n[user]\nname=Test\nemail=test@example.invalid\n');
  if (options.programs) {
    await appendFile(config, '\n[merge "custom"]\n driver=fixture-driver\n');
    await writeFile(join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  await f.git('remote', 'add', 'origin', 'https://forge.invalid/org/repo.git');
  await f.git('remote', 'add', 'another', 'git@other.invalid:org/next.git');
  await f.git('remote', 'add', 'public', 'https://forge.invalid/public/other.git');
  if (options.separatePushUrl)
    await f.git('remote', 'set-url', '--push', 'origin', 'https://forge.invalid/org/different.git');
  deps.git = createProjectGit(d);
  deps.protectedBranch = async () => {
    peer.lookups++;
    return peer.protected;
  };
  deps.settings = { get: (name) => (name === 'git.coAuthor' ? true : undefined) };
  const p = createProjects(deps);
  onTestFinished(async () => {
    await p.close();
    t.close();
  });
  const {
    value: { id: repoId },
  } = await p.service.addProject({ path: 'a'.repeat(22) }, caller);
  const { preview } = await p.service.getRepo({ repoId, preview: true }, caller);
  await p.service.trustProject({ repoId, reviewHash: preview?.reviewHash ?? '' }, caller);
  const worktreeId = p.access.primary(repoId).worktreeId;
  const ids = seedToolRun(t);
  t.db.write(({ conn }) =>
    conn
      .prepare("update conversations set kind='session',worktree_id=?,active_session_id=?")
      .run(worktreeId, ids.sessionId),
  );
  const ctx = {
    ...ids,
    stepId: t.ids.next('stp'),
    root,
    hostId: null,
    allowHost: () => peer.allowed,
  };
  const signal = new AbortController().signal;
  const plan = (action: GitToolAction) => p.gitTools.prepare(action, ctx, signal);
  const run = async (action: GitToolAction) =>
    (await plan(action)).perform(signal, () => {}, false);
  calls.length = 0;
  return {
    ...f,
    t,
    p,
    worktreeId,
    ids,
    ctx,
    calls,
    signal,
    plan,
    run,
    config,
    d,
    repoId,
    transfers,
    peer,
    sandboxed,
  };
}

describe.each(['sha1', 'sha256'] as const)('%s agent tools', (format) => {
  it('L08 §5.12 / L20 AC 1: a forge plan pins a physical branch and head without transfer', async ({
    onTestFinished,
  }) => {
    const { p, ids, ctx, signal, transfers, calls, git, repoId, worktreeId, t } = await project(
      format,
      onTestFinished,
    );
    const owner = p.gitTools;
    expect(owner.forge?.(ids)).toEqual({ repoId, worktreeId });
    const prepare = (input = {}) => owner.prepareForge!(ctx, signal, input);
    await expect(prepare({ ref: '--help' })).rejects.toMatchObject({ code: 'git.invalid_ref' });
    await expect(prepare({ path: '../outside' })).rejects.toThrow();
    expect(calls).toEqual([]);
    const first = await prepare({ head: 'topic', base: 'main' });
    expect(first.headSha).toBe(await git('rev-parse', 'HEAD'));
    expect(first.branch).toBe(await git('branch', '--show-current'));
    expect(first.binding).toMatch(/^[0-9a-f]{64}$/);
    await git('switch', '-c', 'another-branch');
    const next = await prepare();
    expect(next.headSha).toBe(first.headSha);
    expect(next.binding).not.toBe(first.binding);
    expect(next.branch).toBe('another-branch');
    expect(transfers).toEqual([]);
    t.db.write(({ conn }) => conn.prepare("update runs set instruction_source='external'").run());
    expect(() => next.check()).toThrow();
    expect(() => owner.forge?.(ids)).toThrow();
  });
  it('L08 AC 23 / L20 AC 1: read the real checkout without execute authority or network', async ({
    onTestFinished,
  }) => {
    const { p, ids, run, root, calls, git } = await project(format, onTestFinished);
    expect(p.gitTools.available(ids)).toBe(true);
    const head = await git('rev-parse', 'HEAD');
    await writeFile(join(root, 'a.md'), 'dirty\n');
    expect(await run({ kind: 'status' })).toContain('a.md');
    expect(await run({ kind: 'log', limit: 1, path: 'a.md' })).toContain(head);
    expect(await run({ kind: 'show', rev: 'HEAD' })).toContain('+base');
    expect(await run({ kind: 'diff', path: 'a.md', staged: false })).toContain('+dirty');
    expect(await run({ kind: 'diff', staged: true })).toBe('');
    expect(calls.some((a) => a.includes('pull') || a.includes('push') || a.includes('fetch'))).toBe(
      false,
    );
  });
  it('L08 AC 29 / L20 AC 22, 42: refuse invalid operands and implicit fork targets before Git', async ({
    onTestFinished,
  }) => {
    const { plan, calls, t, git, repoId, ctx } = await project(format, onTestFinished);
    for (const action of [
      { kind: 'show', rev: '--output=/tmp/x' },
      { kind: 'switch', name: '-x' },
      { kind: 'fetch', remote: 'ext::bad' },
      { kind: 'branch', name: 'foo', from: 'a:b' },
      { kind: 'diff', path: '../outside', staged: false },
      { kind: 'log', path: '.git/config', limit: 1 },
    ] as const)
      await expect(plan(action)).rejects.toMatchObject({ code: 'git.invalid_ref' });
    expect(calls).toHaveLength(0);
    const fork = join(t.dir, 'fork');
    await git('worktree', 'add', '-b', 'fork', fork, 'HEAD');
    const wid = t.ids.next('wtr');
    t.db.write(({ conn }) => {
      conn
        .prepare(
          "insert into worktrees(id,repo_id,name,path,branch,base_branch,origin_kind,origin_pull_number,origin_pull_head,is_primary,state,created_at,updated_at) values(?,?,'fork',?,'fork','main','pull',4,'fork',0,'ready',0,0)",
        )
        .run(wid, repoId, fork);
      conn.prepare('update conversations set worktree_id=?').run(wid);
    });
    ctx.root = fork;
    for (const target of [{}, { remote: 'origin' }, { branch: 'x' }])
      await expect(plan({ kind: 'push', force: false, ...target })).rejects.toMatchObject({
        code: 'git.pr_from_fork',
      });
    expect(calls).toHaveLength(0);
    const explicit = await plan({ kind: 'push', branch: 'topic', remote: 'another', force: false });
    expect(explicit.endpoint).toMatchObject({ host: 'other.invalid', port: 22 });
  });
  it.for(['paths', 'index', 'all'] as const)(
    'L08 AC 23 / L20 AC 6, 8: single index writer, %s commit and co-author under a checkout reservation',
    async (mode, { onTestFinished }) => {
      const { p, worktreeId, run, root, git } = await project(format, onTestFinished);
      const parent = await git('rev-parse', 'HEAD');
      await p.service.createGitProfile(
        {
          authorName: 'Profile Author',
          authorEmail: 'profile@example.invalid',
          label: 'Profile',
          provider: 'local',
          signing: { kind: 'none' },
        },
        caller,
      );
      await writeFile(join(root, 'a.md'), 'unrelated\n');
      await git('add', '--', 'a.md');
      await writeFile(join(root, 'literal[1].md'), 'selected\n');
      await writeFile(join(root, 'literal1.md'), 'other\n');
      await writeFile(join(root, 'a.md'), 'changed\n');
      const result = await p.access.withWriter(worktreeId, () =>
        run({
          kind: 'commit',
          message: 'Commit ' + mode,
          runHooks: mode !== 'index',
          ...(mode === 'paths'
            ? { paths: ['literal[1].md'] }
            : mode === 'all'
              ? { all: true }
              : {}),
        }),
      );
      const head = await git('rev-parse', 'HEAD');
      expect(result).toContain(head);
      expect(await git('show', '-s', '--format=%an <%ae>', 'HEAD')).toBe(
        'Profile Author <profile@example.invalid>',
      );
      expect(await git('config', '--get', 'user.email')).toBe('test@example.invalid');
      expect(await git('show', '-s', '--format=%B', 'HEAD')).toContain(
        'Co-authored-by: Ada (Koda) <ada@agents.koda.invalid>',
      );
      if (mode === 'index') expect(result).toContain('skipped');
      expect(await git('rev-parse', 'HEAD^')).toBe(parent);
      expect(await git('rev-list', '--count', 'HEAD')).toBe('2');
      expect(await git('diff', '--cached', '--name-only')).toBe(mode === 'paths' ? 'a.md' : '');
      expect(await git('ls-tree', '--name-only', 'HEAD')).toBe(
        mode === 'paths' ? 'a.md\nliteral[1].md' : 'a.md',
      );
      expect(await git('show', 'HEAD:a.md')).toBe(
        { paths: 'base', index: 'unrelated', all: 'changed' }[mode],
      );
      expect(await git('diff', '--name-only')).toBe(mode === 'all' ? '' : 'a.md');
    },
  );
  it('L08 AC 42: local branch, switch and stash stay inside the selected checkout', async ({
    onTestFinished,
  }) => {
    const { run, root, git } = await project(format, onTestFinished);
    await run({ kind: 'branch', name: 'side' });
    await run({ kind: 'switch', name: 'side' });
    expect(await git('branch', '--show-current')).toBe('side');
    await writeFile(join(root, 'a.md'), 'work\n');
    await run({ kind: 'stash', action: 'push' });
    expect(await git('diff')).toBe('');
    await run({ kind: 'stash', action: 'pop' });
    expect(await git('diff')).toContain('+work');
    await expect(run({ kind: 'stash', action: 'pop' })).rejects.toMatchObject({
      code: 'git.stash_not_found',
    });
  });
  it('L08 AC 23 / L20 AC 8: an editor save after staging never becomes part of the approved commit', async ({
    onTestFinished,
  }) => {
    const { deps, run, git, root, calls } = await project(format, onTestFinished);
    const head = await git('rev-parse', 'HEAD');
    const path = join(root, 'a.md');
    await writeFile(path, 'reviewed\n');
    const actual = deps.git.run;
    deps.git.run = async (invocation) => {
      const result = await actual(invocation);
      if (invocation.argv[0] === 'add') await writeFile(path, 'later edit\n');
      return result;
    };
    await expect(
      run({ kind: 'commit', message: 'selected', paths: ['a.md'], runHooks: true }),
    ).rejects.toMatchObject({ code: 'code.hash_stale' });
    expect(calls.some((args) => args.includes('commit'))).toBe(false);
    expect(await git('rev-parse', 'HEAD')).toBe(head);
    expect(await git('show', ':a.md')).toBe('reviewed');
    expect(await git('diff', '--', 'a.md')).toContain('+later edit');
  });
  it('L08 AC 23 / L20 AC 25: recheck staged content, trust and session before any mutation', async ({
    onTestFinished,
  }) => {
    const { plan, root, git, signal, calls, t, p, ids } = await project(format, onTestFinished);
    await writeFile(join(root, 'a.md'), 'before\n');
    await git('add', '--', 'a.md');
    const pending = await plan({ kind: 'commit', message: 'Prepared', runHooks: true });
    await writeFile(join(root, 'a.md'), 'after!\n');
    await git('add', '--', 'a.md');
    await expect(pending.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'code.hash_stale',
    });
    expect(calls.some((a) => a.includes('commit'))).toBe(false);
    t.db.write(({ conn }) => conn.prepare("update runs set instruction_source='external'").run());
    expect(p.gitTools.available(ids)).toBe(false);
    await expect(plan({ kind: 'status' })).rejects.toMatchObject({ code: 'tool.unavailable' });
  });

  it('L16 AC 18 / L20 AC 8: bind a push to its checkout, full HEAD and destination branch', async ({
    onTestFinished,
  }) => {
    const { plan, git, repoId, worktreeId } = await project(format, onTestFinished);
    const head = await git('rev-parse', 'HEAD');
    const push = await plan({ kind: 'push', branch: 'release/topic', force: false });
    expect(push.push).toEqual({ head, branch: 'release/topic', repoId, worktreeId });
    expect((await plan({ kind: 'fetch' })).push).toBeUndefined();
  });

  it('L08 AC 23 / L20 AC 8: classify the actual destination, lease a full ref and reconcile only exact remote results', async ({
    onTestFinished,
  }) => {
    const { run, git, plan, peer, transfers, signal } = await project(format, onTestFinished);
    const head = await git('rev-parse', 'HEAD');
    const push = { kind: 'push', branch: 'topic', force: false } as const;
    expect((await plan({ kind: 'push', force: false })).publish).toBe(true);
    await expect(plan({ kind: 'push', force: true })).rejects.toMatchObject({
      code: 'git.protected_branch',
    });
    expect((await plan(push)).publish).toBe(true);
    peer.protected = true;
    await expect(plan({ ...push, force: true })).rejects.toMatchObject({
      code: 'git.protected_branch',
    });
    peer.protected = false;
    expect((await plan(push)).publish).toBe(false);
    expect((await plan({ ...push, remote: 'public' })).publish).toBe(true);
    await git('update-ref', 'refs/remotes/origin/topic', 'HEAD');
    await run({ ...push, force: true, setUpstream: true });
    expect(transfers[0]).toEqual(
      expect.arrayContaining([
        '--set-upstream',
        '--force-with-lease=refs/heads/topic:' + head,
        'HEAD:refs/heads/topic',
      ]),
    );
    const pending = await plan(push);
    peer.response = head + '\trefs/heads/topic\n';
    expect(await pending.perform(signal, () => {}, true)).toContain(head);
    expect(transfers.map((a) => a.includes('push'))).toEqual([true, false]);
    expect(transfers[1]).toContain('ls-remote');
    peer.response = head + '\trefs/heads/private/refs/heads/topic\n';
    await expect(pending.perform(signal, () => {}, true)).rejects.toMatchObject({
      code: 'run.outcome_unknown',
    });
    expect(transfers.filter((a) => a.includes('push'))).toHaveLength(1);
    peer.response = '';
    peer.code = 128;
    await expect(run(push)).rejects.toMatchObject({ code: 'run.outcome_unknown' });
    expect(transfers.filter((a) => a.includes('push'))).toHaveLength(2);
  });
  it('L09 AC 27 / L20 AC 45: validate both hosts before transfers and re-evaluate after approval', async ({
    onTestFinished,
  }) => {
    const { run, plan, peer, transfers, signal } = await project(format, onTestFinished);
    const alt = { kind: 'fetch', remote: 'another' } as const;
    const pending = await plan(alt);
    expect(pending.endpoint).toMatchObject({ host: 'other.invalid', port: 22 });
    peer.allowed = false;
    await expect(pending.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'guardrail.denied',
    });
    await expect(run({ kind: 'push', branch: 'topic', force: false })).rejects.toMatchObject({
      code: 'guardrail.denied',
    });
    expect(peer.lookups).toBe(0);
    expect(transfers).toHaveLength(0);
    peer.allowed = true;
    await run(alt);
    await run({ kind: 'pull' });
    expect(transfers[0]).toContain('another');
    expect(transfers[1]).toEqual(
      expect.arrayContaining(['pull', '--ff-only', 'origin', 'refs/heads/main']),
    );
    const pull = await plan({ kind: 'pull' });
    await expect(
      pull.perform(
        signal,
        () => {
          throw new KodaError('guardrail.denied');
        },
        false,
      ),
    ).rejects.toMatchObject({ code: 'guardrail.denied' });
    expect(transfers).toHaveLength(2);
  });

  it('L08 AC 23, 42: reviewed programs require the sandbox and cannot fall back to an ordinary process', async ({
    onTestFinished,
  }) => {
    const { plan, git, root, signal, sandboxed } = await project(format, onTestFinished, {
      programs: true,
    });
    await writeFile(join(root, 'a.md'), 'new text\n');
    await git('add', '--', 'a.md');
    const commit = await plan({ kind: 'commit', message: 'with hooks', runHooks: true });
    expect(commit.runsCode).toBe(true);
    expect((await plan({ kind: 'commit', message: 'skip', runHooks: false })).runsCode).toBe(false);
    expect((await plan({ kind: 'pull' })).runsCode).toBe(true);
    await expect(commit.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'guardrail.denied',
    });
    expect(sandboxed).toHaveLength(1);
    expect(await git('rev-list', '--count', 'HEAD')).toBe('1');
  });
  it('L09 AC 27 / L20 AC 8: failed protection queries, expired observations and a moving HEAD do not reuse authority', async ({
    onTestFinished,
  }) => {
    const { plan, peer, deps, signal, transfers, d, git } = await project(format, onTestFinished);
    const action = { kind: 'push', branch: 'topic', force: false } as const;
    peer.protected = false;
    const feature = await plan(action);
    expect(feature.publish).toBe(false);
    peer.protected = undefined;
    await expect(feature.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'code.hash_stale',
    });
    deps.protectedBranch = async () => {
      throw new KodaError('git.network');
    };
    const pending = await plan(action);
    expect(pending.publish).toBe(true);
    const grant = d.authorize;
    d.authorize = async (request) => {
      await git('commit', '--allow-empty', '-m', 'moved');
      return grant(request);
    };
    await expect(pending.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'code.hash_stale',
    });
    expect(transfers).toHaveLength(0);
  });

  it('L20 AC 8: a fetch cannot renew an approved force lease and an explicit rejection is a known failure', async ({
    onTestFinished,
  }) => {
    const { peer, git, plan, run, signal, transfers } = await project(format, onTestFinished);
    const action = { kind: 'push', branch: 'feature', force: true } as const;
    peer.protected = false;
    await git('update-ref', 'refs/remotes/origin/feature', 'HEAD');
    await git('commit', '--allow-empty', '-m', 'new');
    const force = await plan(action);
    await git('update-ref', 'refs/remotes/origin/feature', 'HEAD');
    await expect(force.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'code.hash_stale',
    });
    expect(transfers).toHaveLength(0);
    peer.response = '!\tHEAD:refs/heads/feature\t[rejected] (non-fast-forward)\n';
    peer.code = 1;
    await expect(run(action)).rejects.toMatchObject({ code: 'git.rejected_non_fast_forward' });
    expect(transfers).toHaveLength(1);
  });
  it('L08 AC 23 / L20 AC 3: no staging after work bytes change or checkout trust is revoked', async ({
    onTestFinished,
  }) => {
    const { grants, root, plan, calls, signal } = await project(format, onTestFinished);
    await writeFile(join(root, 'new.md'), 'before');
    const action = {
      kind: 'commit',
      message: 'selected',
      paths: ['new.md'],
      runHooks: true,
    } as const;
    const selected = await plan({ ...action, paths: [...action.paths] });
    await writeFile(join(root, 'new.md'), 'after!');
    await expect(selected.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'code.hash_stale',
    });
    grants.clear();
    await expect(selected.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'code.untrusted',
    });
    expect(calls.some((a) => a.includes('add') || a.includes('commit'))).toBe(false);
  });

  it('L20 AC 8: cached protection for the fetch URL cannot lower risk at a separate push URL', async ({
    onTestFinished,
  }) => {
    const { plan, peer, transfers } = await project(format, onTestFinished, {
      separatePushUrl: true,
    });
    peer.protected = false;
    const operation = await plan({ kind: 'push', branch: 'topic', force: false });
    expect(operation.endpoint).toMatchObject({ host: 'forge.invalid', separatePushUrl: true });
    expect(operation.publish).toBe(true);
    expect(peer.lookups).toBe(0);
    expect(transfers).toHaveLength(0);
  });

  it('L20 AC 7, 45: the project account does not follow a named alternate remote on the same host', async ({
    onTestFinished,
  }) => {
    const { deps, run, transfers, t, d, plan, signal } = await project(format, onTestFinished);
    const id = t.ids.next('acc');
    deps.forge.status = () => ({ state: 'ok', account: { id } });
    const accounts: (string | undefined)[] = [];
    d.authorize = async ({ accountId }) => {
      accounts.push(accountId);
      throw new KodaError('git.auth_failed');
    };
    await expect(run({ kind: 'fetch', remote: 'public' })).rejects.toMatchObject({
      code: 'git.auth_failed',
    });
    await expect(run({ kind: 'fetch' })).rejects.toMatchObject({ code: 'git.auth_failed' });
    expect(accounts).toEqual([undefined, id]);
    const before = await plan({ kind: 'fetch' });
    expect(before.accountId).toBe(id);
    expect((await plan({ kind: 'fetch', remote: 'public' })).accountId).toBeUndefined();
    expect((await plan({ kind: 'fetch', remote: 'another' })).accountId).toBeUndefined();
    deps.forge.status = () => ({ state: 'no-account' });
    await expect(before.perform(signal, () => {}, false)).rejects.toMatchObject({
      code: 'code.hash_stale',
    });
    expect(accounts).toHaveLength(2);
    expect(transfers).toHaveLength(0);
  });
  it('L20 AC 1 / R3030: the native forge owner and real signed checkout reject a branch switch at an unchanged commit', async ({
    onTestFinished,
  }) => {
    const f = await project(format, onTestFinished);
    const { t, ctx, repoId, signal } = f;
    const accountId = t.ids.next('acc');
    t.db.conn
      .prepare(
        "insert into integration_accounts(id,integration_id,external_id,name,handle,auth_method,base_url,connected_at) values(?,'github','1','test','bob','token','https://forge.invalid',0)",
      )
      .run(accountId);
    const sent: string[] = [];
    const forge = createForge({
      ...t,
      events: f.deps.events,
      domainBus: f.deps.domainBus,
      activeAgent: () => undefined,
      resolve: () => ({
        repoId,
        accountId,
        provider: 'github',
        host: 'forge.invalid',
        path: 'org/repo',
        format,
        handle: 'bob',
      }),
      authorize: async (_target, signal) => ({
        origin: 'https://forge.invalid',
        signal,
        headers: {},
        clean: (v) => v,
      }),
      transport: {
        send: async (request) => {
          sent.push(request.url);
          return Response.json([]);
        },
        checkOAuth: async () => {},
      },
      draftPrs: () => false,
      pushed: async () => {
        throw new Error('unexpected transfer');
      },
      run: async () => {
        throw new Error('unexpected run');
      },
    });
    try {
      const owner = forge.agentTools(f.p.gitTools, {
        grant: () => ({
          agentId: idSchema('agt').parse(ctx.agentId),
          access: 'read',
          askFirst: false,
          replyInPlace: false,
        }),
        membership: () => ({ agentIds: [ctx.agentId] }),
        scopeEnabled: (_integration, scope) => scope === 'repo:read',
      });
      const plan = () => owner.prepare({ kind: 'pr_list', state: 'open' }, ctx, signal);
      const first = await plan();
      expect(sent).toHaveLength(0);
      await f.git('switch', '-c', 'changed');
      await expect(first.perform(signal, () => {}, false)).rejects.toMatchObject({
        code: 'code.hash_stale',
      });
      expect(sent).toHaveLength(0);
      const current = await plan();
      expect(current.binding).not.toBe(first.binding);
      expect((await current.perform(signal, () => {}, false)).output).toEqual({ items: [] });
      expect(sent).toEqual([
        'https://forge.invalid/api/v3/repos/org/repo/pulls?state=all&per_page=100',
      ]);
      expect(f.transfers).toEqual([]);
    } finally {
      await forge.close();
    }
  });
});
