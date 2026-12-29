import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { migratedTestDb } from '../../db/testing';
import type { Workspace } from '../../workspace';
import type { GitInvocation } from '../ports';
import { createProjectGit } from './index';
import { setup } from './testing';

const hostId = 'hst_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const remote = 'ssh://fixture@forge.invalid/org/repo.git';
const push = ['push', '--end-of-options', 'origin', 'HEAD:refs/heads/main'] as const;
const transfer = { direction: 'push', remote: 'origin' } as const;
async function host(url = remote) {
  const t = await setup('sha1', migratedTestDb());
  await appendFile(t.config, '\n[remote "origin"]\nurl = ' + url + '\n');
  const calls: Parameters<Workspace['exec']>[] = [];
  const authorize = vi.fn(t.deps.authorize);
  const lstat = vi.fn<Workspace['lstat']>(async () => null);
  const exec: Workspace['exec'] = async (...args) => {
    calls.push(args);
    const [file, argv, options] = args;
    if (options.env.GIT_ALLOW_PROTOCOL)
      return t.deps.workspace.exec('sh', ['-c', 'echo "Permission denied" >&2; exit 128'], {
        ...options,
        env: {},
      });
    const env: Record<string, string> = { ...options.env, HOME: t.root, USERPROFILE: t.root };
    for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'PATHEXT']) {
      const value = process.env[name];
      if (value) env[name] = value;
    }
    return t.deps.workspace.exec(file, argv, { ...options, env });
  };
  const workspace = {
    ...t.deps.workspace,
    target: { kind: 'host', hostId } as const,
    exec,
    lstat,
  };
  const deps = { ...t.deps, authorize, workspace, hostId };
  const client = createProjectGit(deps);
  const target = { cwd: t.cwd, signal: t.signal };
  const run = (argv: GitInvocation['argv'], extra: Partial<GitInvocation> = {}) =>
    client.run({ ...target, argv, ...extra });
  return { ...t, target, deps, client, run, lstat, authorize, calls };
}

it('L20 §5.1: host Git keeps desktop authority out of every child including the push', async () => {
  const t = await host();
  const name = 'two words.txt';
  await writeFile(join(t.cwd, name), 'data');
  const status = await t.run(['status', '--porcelain', '-z']);
  expect(status.stdout.toString()).toBe('?? ' + name + '\0');
  await t.run(['add', '--', name]);
  await t.run(['commit', '-m', 'fixture']);
  await expect(t.run(push, { transfer })).rejects.toMatchObject({ code: 'git.ssh_auth_failed' });
  const last = t.calls.at(-1);
  expect(last?.[1]).toContain('push');
  expect(last?.[2].env).toMatchObject({
    GIT_ALLOW_PROTOCOL: 'ssh',
    GIT_SSH_COMMAND: 'ssh -o BatchMode=yes',
  });
  for (const [, , { env }] of t.calls) {
    for (const key of ['HOME', 'PATH', 'USERPROFILE', 'SSH_AUTH_SOCK', 'GNUPGHOME', 'GPG_TTY'])
      expect(env).not.toHaveProperty(key);
  }
  expect(t.authorize).not.toHaveBeenCalled();
});
it('L20 §5.1: only a transfer over SSH gets the agent, on a host that is set to have it', async () => {
  const t = await host();
  let on = true;
  const git = createProjectGit({ ...t.deps, forwardAgent: () => on });
  await t.commit('a.txt', 'text');
  const run = () => git.run({ ...t.target, argv: push, transfer });
  await expect(run()).rejects.toMatchObject({
    code: 'git.ssh_auth_failed',
    messageRef: { key: 'git.ssh_auth_failed' },
  });
  const given = t.calls.filter(([, , { forwardAgent }]) => forwardAgent);
  expect(given.map(([, argv]) => argv.includes('push'))).toEqual([true]);
  t.calls.length = 0;
  on = false;
  await expect(run()).rejects.toMatchObject({
    messageRef: { key: 'git.ssh_auth_failed', params: { context: 'onHost' } },
  });
  expect(t.calls.some(([, , { forwardAgent }]) => forwardAgent)).toBe(false);
});
it('L20 §5.1: host mismatch, local trust or private desktop state stop before exec', async () => {
  const t = await host();
  const denied = { code: 'code.path_denied' };
  const status = { ...t.target, argv: ['status'] as const };
  const { hostId: expected, ...desktop } = t.deps;
  await expect(createProjectGit(desktop).run(status)).rejects.toMatchObject(denied);
  await expect(
    createProjectGit({ ...desktop, hostId: expected + '2' }).run(status),
  ).rejects.toMatchObject(denied);
  await expect(t.client.inspect(t.cwd, t.signal)).rejects.toMatchObject(denied);
  await expect(
    t.run(['commit', '-m', 'fixture'], { trustedHash: '0'.repeat(64) }),
  ).rejects.toMatchObject(denied);
  await expect(t.run(['status'], { indexFile: join(t.cwd, 'private') })).rejects.toMatchObject(
    denied,
  );
  await expect(
    t.run(push, { transfer: { ...transfer, accountId: 'acc_fixture' } }),
  ).rejects.toMatchObject(denied);
  expect(t.calls).toEqual([]);
});
it('L20 §5.1: the desktop HTTPS helper cannot answer a host transfer', async () => {
  const t = await host('https://forge.invalid/org/repo.git');
  await expect(t.run(push, { transfer })).rejects.toMatchObject({ code: 'git.url_refused' });
  expect(t.authorize).not.toHaveBeenCalled();
  expect(t.calls.some(([, , opts]) => !!opts.env.GIT_ALLOW_PROTOCOL)).toBe(false);
});
it('L20 §5.1: LFS checks the host working tree even when no local config exists', async () => {
  const t = await host();
  await t.commit('.gitattributes', '*.dat filter=lfs\n');
  t.lstat.mockResolvedValue({
    kind: 'symlink',
    size: 5,
    mtimeMs: 0,
    mode: 0,
    dev: 1,
    ino: 2,
    nlink: 1,
  });
  await expect(t.run(push, { transfer })).rejects.toMatchObject({ code: 'git.url_refused' });
  expect(t.lstat).toHaveBeenCalledWith(join(t.cwd, '.lfsconfig'));
  expect(t.calls.some(([, , opts]) => !!opts.env.GIT_ALLOW_PROTOCOL)).toBe(false);
});

it.each(['config', 'cat-file'])(
  'L20 §5.1: a target change after %s stops all further host reads',
  async (step) => {
    const t = await host();
    if (step === 'cat-file') await t.commit('.gitattributes', '*.dat filter=lfs\n');
    let active = hostId;
    const workspace = {
      ...t.deps.workspace,
      get target() {
        return { kind: 'host' as const, hostId: active };
      },
      async exec(...args: Parameters<Workspace['exec']>) {
        const handle = await t.deps.workspace.exec(...args);
        if (args[1].includes(step)) active = hostId + '2';
        return handle;
      },
    };
    const git = createProjectGit({ ...t.deps, workspace });
    const run =
      step === 'config'
        ? git.run({ ...t.target, argv: ['status'] })
        : git.run({ ...t.target, argv: push, transfer });
    await expect(run).rejects.toMatchObject({
      code: 'code.path_denied',
    });
    expect(t.calls.at(-1)?.[1]).toContain(step);
    expect(t.lstat).not.toHaveBeenCalled();
  },
);
