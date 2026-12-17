import { KodaError } from '../../kernel';
import { migratedTestDb } from '../../db/testing';
import { appendFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { Workspace } from '../../workspace';
import type { GitAuthorization, ObjectFormat } from '../ports';
import { setup } from './testing';
import { matchesGitCredential } from './index';

const url = 'https://forge.invalid:8443/org/repo.git';
const accountId = 'acc_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const fetch = ['fetch', '--end-of-options', 'origin'] as const;
const push = ['push', '--end-of-options', 'origin', 'HEAD:refs/heads/main'] as const;
const transfer = { direction: 'push', remote: 'origin', accountId } as const;
function reply(exitCode = 0, body = '') {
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
async function network(format: ObjectFormat, remote = url) {
  const t = await setup(format, migratedTestDb());
  await appendFile(t.config, '\n[remote "origin"]\nurl = ' + remote + '\n');
  const operations: Parameters<Workspace['exec']>[] = [];
  const orig = t.deps.workspace.exec;
  const helperPath = join(t.root, 'synthetic-helper');
  await writeFile(helperPath, '');
  const state = {
    nativeHelp: false,
    disposed: 0,
    port: 8443,
    fail: false,
    missing: false,
    authorized: 0,
  };
  t.deps.workspace.exec = async (...args) => {
    const [, argv, opts] = args;
    if (!state.nativeHelp && argv.includes('help')) return reply(0, 'http.curloptResolve\n');
    if (!opts.env.GIT_ALLOW_PROTOCOL && !argv.includes('lfs')) return orig(...args);
    operations.push(args);
    return reply(argv.includes('lfs') && state.missing ? 1 : state.fail ? 128 : 0);
  };
  t.deps.authorize = async (input) => {
    state.authorized++;
    const grant: GitAuthorization = { host: 'forge.invalid', port: state.port, address: '8.8.8.8' };
    if (input.accountId)
      grant.credential = {
        accountId,
        helperPath,
        dispose() {
          state.disposed++;
        },
      };
    return grant;
  };
  return { ...t, operations, state, helperPath };
}
describe.each(['sha1', 'sha256'] as const)('%s', (format) => {
  it('L20 AC 45: the helper can detect local transport changes made during a transfer', async () => {
    const { run, config, inspect, deps, state } = await network(format);
    const trustedHash = (await inspect()).gitConfigHash;
    const grant = deps.authorize;
    let check: (() => Promise<void>) | undefined;
    deps.authorize = async (input) => {
      check = input.recheck;
      return grant(input);
    };
    const exec = deps.workspace.exec;
    deps.workspace.exec = async (...args) => {
      if (args[2].env.GIT_ALLOW_PROTOCOL) {
        expect(check).toBeTypeOf('function');
        await check?.();
        await appendFile(config, '\n[http]\nproxy = https://invalid.invalid\n');
        await expect(check?.()).rejects.toMatchObject({ code: 'code.git_config_changed' });
      }
      return exec(...args);
    };
    await run(fetch, { transfer: { ...transfer, direction: 'fetch' }, trustedHash });
    expect(state.disposed).toBe(1);
  });
  it('L20 AC 7: gate the account operation on the actual installed Git config inventory', async () => {
    const { state, run, git, calls } = await network(format);
    const actual = (await git.run(['help', '--config'], 1024 * 1024)).toString();
    state.nativeHelp = true;
    const request = run(fetch, { transfer: { ...transfer, direction: 'fetch' } });
    if (/^http\.curloptresolve\r?$/im.test(actual)) {
      expect((await request).exitCode).toBe(0);
      expect(state.authorized).toBe(1);
    } else {
      await expect(request).rejects.toMatchObject({ code: 'git.version_too_old' });
      expect(state.authorized).toBe(0);
    }
    expect(calls.some(([, args]) => args.at(-2) === 'help' && args.at(-1) === '--config')).toBe(
      true,
    );
  });
  it('L20 AC 7: an HTTPS transfer requires resolution pinning before acquiring a credential', async () => {
    const { deps, state, run, operations } = await network(format);
    const invoke = deps.workspace.exec;
    deps.workspace.exec = async (...args) =>
      args[1].includes('help') ? reply(0, 'http.followRedirects\n') : invoke(...args);
    await expect(
      run(fetch, { transfer: { ...transfer, direction: 'fetch' } }),
    ).rejects.toMatchObject({ code: 'git.version_too_old' });
    expect(state.authorized).toBe(0);
    expect(operations).toHaveLength(0);
  });
  it('L20 AC 7, 23, 45: bind authority, reset all helpers and release the grant after success, mismatch and failure', async () => {
    const { run, state, operations, config, inspect } = await network(format);
    await appendFile(config, '[credential "https://forge.invalid:8443"]\nhelper = untrusted\n');
    const trustedHash = (await inspect()).gitConfigHash;
    await run(fetch, { transfer: { ...transfer, direction: 'fetch' }, trustedHash });
    const [, args, opts] = operations[0]!;
    expect(args).toContain('--no-recurse-submodules');
    expect(args).toContain('http.curloptResolve=forge.invalid:8443:8.8.8.8');
    expect(args.findLastIndex((a) => a.startsWith('credential.helper='))).toBeGreaterThan(
      args.indexOf('credential.https://forge.invalid:8443.helper='),
    );
    expect(opts.env.GIT_TERMINAL_PROMPT).toBe('0');
    expect(state.disposed).toBe(1);
    state.port = 443;
    await expect(
      run(fetch, { transfer: { ...transfer, direction: 'fetch' }, trustedHash }),
    ).rejects.toMatchObject({ code: 'git.credential_host_mismatch' });
    expect(state.disposed).toBe(2);
    state.port = 8443;
    state.fail = true;
    await expect(
      run(fetch, { transfer: { ...transfer, direction: 'fetch' }, trustedHash }),
    ).rejects.toMatchObject({ code: 'git.network' });
    expect(state.disposed).toBe(3);
  });
  it('L20 AC 22, 23, 3: every push destination, proxy, upload-pack and rewrites checked before grant', async () => {
    const { run, config, state, operations } = await network(format);
    const { readFile } = await import('node:fs/promises');
    const original = await readFile(config, 'utf8');
    await appendFile(config, '[http]\nproxy = https://proxy.invalid\n');
    await run(fetch, { transfer: { ...transfer, direction: 'fetch' } });
    expect(operations[0]?.[1].filter((v) => v.startsWith('credential.helper='))).toEqual([
      'credential.helper=',
    ]);
    for (const setting of [
      'pushurl = ' + url + '\npushurl = https://other.invalid/org/repo',
      'pushurl = ext::bad',
      'uploadpack = bad',
      '[core]\ngitProxy = bad',
      '[url "file:///"]\ninsteadOf = https://',
    ]) {
      await writeFile(config, original + setting + '\n');
      await expect(run(push, { transfer })).rejects.toMatchObject({
        code: expect.stringMatching(/^git\.(credential_host_mismatch|url_refused)$/),
      });
    }
    expect(state.authorized).toBe(1);
    expect(operations.length).toBe(1);
  });
  it('L03 AC 25, L20 AC 24: SSH is batch-only and gets the local agent only for the transfer', async () => {
    const { run, state, operations, deps } = await network(format, 'git@forge.invalid:org/repo');
    deps.env = { ...deps.env, GIT_SSH_COMMAND: 'untrusted' };
    state.fail = true;
    await expect(
      run(fetch, { transfer: { direction: 'fetch', remote: 'origin' } }),
    ).rejects.toMatchObject({ code: 'git.ssh_auth_failed' });
    expect(operations[0]?.[2]).toMatchObject({
      env: { GIT_SSH_COMMAND: 'ssh -o BatchMode=yes', SSH_AUTH_SOCK: deps.env.SSH_AUTH_SOCK },
      timeoutMs: 7000,
    });
    expect(state.authorized).toBe(0);
  });
  it('L20 AC 25, 7: rechecks trust after grant acquisition, then releases without dispatch', async () => {
    const { deps, run, inspect, config, state, operations } = await network(format);
    const trustedHash = (await inspect()).gitConfigHash;
    const grant = deps.authorize;
    deps.authorize = async (input) => {
      const result = await grant(input);
      await appendFile(config, '[http]\nproxy = changed\n');
      return result;
    };
    await expect(
      run(fetch, { transfer: { ...transfer, direction: 'fetch' }, trustedHash }),
    ).rejects.toMatchObject({ code: 'code.git_config_changed' });
    expect(state.disposed).toBe(1);
    expect(operations).toHaveLength(0);
  });
  it('L20 AC 25, 44: a new push destination during LFS upload invalidates the pending publication', async () => {
    const { run, state, config, commit, deps, operations } = await network(format);
    await commit('.gitattributes', '*.dat filter=lfs\n');
    const dispatch = deps.workspace.exec;
    deps.workspace.exec = async (...args) => {
      if (args[1].includes('lfs'))
        await appendFile(config, 'pushurl = https://other.invalid/repo\n');
      return dispatch(...args);
    };
    await expect(run(push, { transfer })).rejects.toMatchObject({
      code: 'code.git_config_changed',
    });
    expect(operations).toHaveLength(1);
    expect(state.disposed).toBe(1);
  });
  it('L20 AC 44: local Git LFS metadata and a same-repository configuration are accepted', async () => {
    const { run, config, commit, operations } = await network(format);
    await appendFile(config, '[lfs]\nrepositoryformatversion = 0\n');
    await commit('.lfsconfig', '[lfs]\nurl = ' + url + '/info/lfs\n');
    await commit('.gitattributes', '*.dat filter=lfs\n');
    await run(push, { transfer });
    expect(operations).toHaveLength(2);
  });
  it('L08 AC 42, L20 AC 44: global LFS clean filter stages a pointer; upload before ref dispatch, fail closed without LFS', async () => {
    const { run, state, operations, commit, root, cwd } = await network(format);
    await writeFile(join(root, '.gitconfig'), '[filter "lfs"]\nclean = "sed s/payload/pointer/"\n');
    await commit('.gitattributes', '*.dat filter=lfs\n');
    await commit('file.dat', 'payload\n');
    expect((await run(['show', 'HEAD:file.dat'])).stdout.toString()).toBe('pointer\n');
    expect((await run(['status', '--porcelain'])).stdout.toString()).toBe('');
    await run(push, { transfer });
    expect(operations.map(([, args]) => (args.includes('lfs') ? 'lfs' : 'push'))).toEqual([
      'lfs',
      'push',
    ]);
    expect(operations[0]?.[1].slice(-5)).toEqual([
      'lfs',
      'push',
      '--',
      'origin',
      'refs/heads/main',
    ]);
    state.missing = true;
    await expect(run(push, { transfer })).rejects.toMatchObject({ code: 'git.lfs_missing' });
    expect(operations.length).toBe(3);
    await writeFile(join(cwd, '.lfsconfig'), '[lfs]\nurl=https://other.invalid/repo\n');
    await expect(run(push, { transfer })).rejects.toMatchObject({ code: 'git.url_refused' });
    expect(operations.length).toBe(3);
  });
});
it('L20 AC 7, 23, 45: credential protocol binds exact host, port and repository throughout two requests', () => {
  for (const u of [new URL(url), new URL('https://forge.invalid/org/repo.git')]) {
    const request = 'protocol=https\nhost=' + u.host + '\npath=org/repo.git\n';
    expect(matchesGitCredential(request, u)).toBe(true);
    expect(matchesGitCredential(request + 'username=fixture\n', u)).toBe(true);
    for (const bad of [
      request.replace(u.host, u.port ? u.hostname : u.hostname + ':8443'),
      request.replace('repo', 'other'),
      request + 'host=other.invalid\n',
      request.replace('https', 'http'),
      request.replace(u.host, u.host + '@evil.invalid'),
    ])
      expect(matchesGitCredential(bad, u)).toBe(false);
  }
});

describe.each(['sha1', 'sha256'] as const)('%s agent authority', (format) => {
  it('L20 AC 8, 23: a repeated push URL cannot dispatch twice under one approval', async () => {
    const { client, cwd, signal, config, inspect, state, operations } = await network(format);
    await appendFile(config, ('pushurl = ' + url + '\n').repeat(2));
    const trustedHash = (await inspect()).gitConfigHash;
    await expect(client.endpoint!({ cwd, signal, transfer, trustedHash })).rejects.toMatchObject({
      code: 'git.credential_host_mismatch',
    });
    expect(state.authorized).toBe(0);
    expect(operations).toHaveLength(0);
  });
  it('L08 AC 42, L20 AC 8: recheck the actual push endpoint without repeating a push or an LFS upload', async () => {
    const { client, cwd, signal, config, commit, run, operations, inspect } = await network(format);
    await commit('.gitattributes', '*.dat filter=lfs\n');
    const pushUrl = 'https://forge.invalid:8443/org/push.git';
    await appendFile(config, 'pushurl = ' + pushUrl + '\n');
    const trustedHash = (await inspect()).gitConfigHash;
    const target = await client.endpoint!({ cwd, signal, transfer, trustedHash });
    expect(target).toMatchObject({ host: 'forge.invalid', port: 8443 });
    expect(JSON.stringify(target)).not.toContain('/org/');
    const agent = { runId: 'run_one', stepId: 'stp_one', execute: false, check() {}, target };
    await run(['ls-remote', '--refs', '--end-of-options', 'origin', 'refs/heads/main'], {
      transfer,
      agent,
      trustedHash,
    });
    expect(operations).toHaveLength(1);
    expect(operations[0]?.[1].slice(-5)).toEqual([
      'ls-remote',
      '--refs',
      '--end-of-options',
      pushUrl,
      'refs/heads/main',
    ]);
    expect(operations[0]?.[2]).toMatchObject({ runId: 'run_one', stepId: 'stp_one' });
    await expect(
      run(push, {
        transfer,
        trustedHash,
        agent: { ...agent, target: { ...target, digest: '0'.repeat(64) } },
      }),
    ).rejects.toMatchObject({ code: 'code.git_config_changed' });
    expect(operations).toHaveLength(1);
  });
  it('L09 AC 27, L20 AC 45: a revoked connection stops the transfer after authorization', async () => {
    const { client, cwd, signal, run, operations, inspect, state, commit } = await network(format);
    await commit('a.md', 'initial\n');
    const trustedHash = (await inspect()).gitConfigHash;
    const target = await client.endpoint!({ cwd, signal, transfer, trustedHash });
    let checks = 0;
    const agent = {
      runId: 'run_one',
      stepId: 'stp_one',
      execute: false,
      target,
      check() {
        checks++;
        if (state.authorized) throw new KodaError('guardrail.denied');
      },
    };
    await expect(run(push, { agent, transfer, trustedHash })).rejects.toMatchObject({
      code: 'guardrail.denied',
    });
    expect(checks).toBeGreaterThan(1);
    expect(state).toMatchObject({ authorized: 1, disposed: 1 });
    expect(operations).toHaveLength(0);
  });
});
