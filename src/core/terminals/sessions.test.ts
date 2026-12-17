import { it, expect, onTestFinished, vi } from 'vitest';
import { createDomainBus } from '../kernel';
import { migratedTestDb } from '../db/testing';
import { createLocalWorkspace, type ProcessHandle, type SpawnOpts } from '../workspace';
import { createRedactor } from '../secrets';
import { createTerminals } from './index';
import { PassThrough } from 'node:stream';

const owner = { principal: 'local-desktop', clientId: 'local' } as const;
function fixture(testEcho = false) {
  const t = migratedTestDb();
  const redactor = createRedactor();
  const write = vi.fn(),
    pause = vi.fn(),
    resume = vi.fn(),
    resize = vi.fn(),
    put = vi.fn(async () => {
      throw new Error('offline');
    });
  const spawn = vi.fn(
    async (_argv: readonly string[], _opts: SpawnOpts): Promise<ProcessHandle> => {
      const output = new PassThrough();
      let finish: (code: number) => void = () => {};
      const exited = new Promise<{ exitCode: number; signal: null }>((resolve) => {
        finish = (exitCode) => {
          output.end();
          resolve({ exitCode, signal: null });
        };
      });
      children.push({ output, finish });
      return {
        pid: 1,
        pgid: 1,
        output,
        exited,
        write,
        endInput: vi.fn(),
        kill: () => finish(9),
        pty: { pause, resume, resize, snapshot: async () => ({ seq: 1, data: 'screen' }) },
      };
    },
  );
  const children: { output: PassThrough; finish(code: number): void }[] = [];
  const realpath = vi.fn(async (p: string) => p);
  const workspace = createLocalWorkspace({
    clock: t.clock,
    token: t.ids.ulid,
    guard: () => 'ok',
    sandbox: 'unsandboxed',
    trashDir: t.dir,
    platform: 'linux',
  });
  const sessions = createTerminals({
    ...t,
    settings: { get: () => 1000 },
    domainBus: createDomainBus(),
    env: { HOME: t.dir, SHELL: '/bin/sh', UNLISTED: 'fixture' },
    home: '/fixture',
    testEcho,
    blobs: { put, removeRef: vi.fn(), resolve: () => undefined, verify: async () => 'missing' },
    redactor,
    workspace: (hostId) => ({
      ...workspace,
      target: hostId ? { kind: 'host', hostId } : { kind: 'local' },
      spawn,
      realpath,
      lstat: async () => ({ kind: 'dir', size: 0, dev: 0, ino: 0, mtimeMs: 0, mode: 0, nlink: 1 }),
      listListeningPorts: async () => [],
    }),
    projects: () => {
      throw new Error();
    },
    pty: { spawn: vi.fn(), close: vi.fn() },
  });
  onTestFinished(async () => {
    await sessions.close();
    t.close();
  });
  return {
    ...t,
    redactor,
    sessions,
    realpath,
    service: sessions.service,
    children,
    spawn,
    put,
    write,
    pause,
    resume,
    resize,
  };
}
it('L28 AC 12 / L20 AC 17: the opted-in local contract PTY uses a fixed echo child only for user sessions', async () => {
  const f = fixture(true);
  await f.service.createTerminal({ cols: 80, rows: 24 }, owner);
  expect(f.spawn.mock.calls[0]?.[0]).toEqual([
    process.execPath,
    '-e',
    expect.stringContaining('koda-echo:'),
  ]);
  const login = { argv: ['cli', 'login'] as const, cwd: '/fixture', env: {} };
  await f.sessions.spawnForSignIn(login);
  expect(f.spawn.mock.calls[1]?.[0]).toEqual(login.argv);
});
it('L20 AC 33, L20 AC 38: keeps the fake host login private, only types a reviewed installer, and reports exit', async () => {
  const f = fixture();
  const hostId = f.ids.next('hst');
  const command = {
    hostId,
    argv: ['codex', 'login'] as const,
    cwd: '/remote',
    env: { CODEX_HOME: '/remote/test' },
  };
  const started = await f.sessions.spawnForSignIn(command);
  expect(f.spawn.mock.calls[0]?.[0]).toEqual(command.argv);
  expect(f.spawn.mock.calls[0]?.[1].env).toEqual({
    CODEX_HOME: '/remote/test',
    TERM: 'xterm-256color',
  });
  expect(f.sessions.current(started.id)).toMatchObject({ kind: 'signin', hostId });
  f.children[0]?.finish(0);
  expect(await started.exited).toBe(0);
  expect(f.put).not.toHaveBeenCalled();
  await expect(
    f.sessions.spawnForSignIn({ ...command, prefill: 'install\r' }),
  ).rejects.toMatchObject({ code: 'rpc.invalid_input' });
  await f.sessions.spawnForSignIn({ ...command, prefill: 'install codex' });
  expect(f.spawn.mock.calls[1]?.[0]).toEqual(['/bin/sh', '-l']);
  expect(f.write.mock.calls.map((c) => Buffer.from(c[0]).toString())).toEqual(['install codex']);
  expect(JSON.stringify(f.db.conn.prepare('select * from terminals').all())).not.toContain('codex');
});
it('L20 AC 17: Restart preserves one tab and denies replay from an earlier process', async () => {
  const f = fixture();
  const size = { cols: 95, rows: 32 };
  const {
    value: { id },
  } = await f.service.createTerminal({ ...size, cwd: '/fixture/repo' }, owner);
  await expect(f.service.restartTerminal({ id }, owner)).rejects.toMatchObject({
    code: 'rpc.invalid_input',
  });
  await f.service.renameTerminal({ id, title: 'shell A' }, owner);
  await f.service.killTerminal({ id }, owner);
  expect(f.sessions.current(id)?.state).toBe('exited');
  await expect(
    f.service.restartTerminal({ id }, { ...owner, principal: 'agent:agent' }),
  ).rejects.toMatchObject({ code: 'rpc.forbidden' });
  const one = f.service.restartTerminal({ id }, owner);
  await expect(f.service.restartTerminal({ id }, owner)).rejects.toMatchObject({
    code: 'rpc.invalid_input',
  });
  const { value, changeSeq } = await one;
  expect(value).toMatchObject({
    ...size,
    id,
    cwd: '/fixture/repo',
    title: 'shell A',
    state: 'running',
    exitCode: null,
    generation: changeSeq,
  });
  expect(await f.service.listTerminals({}, owner)).toEqual([value]);
  expect(f.sessions.current(id)).toEqual(value);
  expect(f.spawn).toHaveBeenCalledTimes(2);
  expect(f.spawn.mock.calls[1]?.[1]).toMatchObject({ cwd: '/fixture/repo', pty: size });
  f.children[1]?.output.write('new');
  const stale = await f.service.attachTerminal({ id, after: 0 }, owner);
  expect((await stale.next()).value).toMatchObject({ type: 'snapshot' });
  await stale.return?.();
  const live = await f.service.attachTerminal({ id, after: 0, generation: changeSeq }, owner);
  expect((await live.next()).value).toMatchObject({
    type: 'items',
    items: [{ kind: 'output', data: 'new' }],
  });
  await live.return?.();
});
it('L20 AC 17: Restart rejects cwd drift and does not revive a tab closed during preparation', async () => {
  const f = fixture();
  const {
    value: { id },
  } = await f.service.createTerminal({ cols: 100, rows: 22 }, owner);
  await f.service.killTerminal({ id }, owner);
  f.realpath.mockResolvedValueOnce('/different');
  await expect(f.service.restartTerminal({ id }, owner)).rejects.toMatchObject({
    code: 'code.path_denied',
  });
  expect(f.sessions.current(id)?.state).toBe('exited');
  const starting = f.service.restartTerminal({ id }, owner);
  const denied = expect(starting).rejects.toMatchObject({
    code: expect.stringMatching(/^(rpc.not_found|terminal.exited|terminal.spawn_failed)$/),
  });
  await f.service.closeTerminal({ id }, owner);
  await denied;
  expect(f.sessions.current(id)).toBeUndefined();
  expect(f.spawn).toHaveBeenCalledTimes(1);
});
it('L20 AC 33: Restart never reuses a sign-in invocation, environment or remote input', async () => {
  const f = fixture();
  const { id, exited } = await f.sessions.spawnForSignIn({
    argv: ['cli', 'login'],
    cwd: '/fixture',
    env: { CODEX_HOME: '/fixture/private' },
  });
  f.children[0]?.finish(0);
  await exited;
  await expect(
    f.service.restartTerminal(
      { id },
      { ...owner, principal: 'device:dev_01JF0000000000000000000000' },
    ),
  ).rejects.toMatchObject({ code: 'rpc.forbidden' });
  const { value } = await f.service.restartTerminal({ id }, owner);
  expect(value).toMatchObject({ id, kind: 'user', state: 'running' });
  expect(value.remoteInput).toBeUndefined();
  expect(f.spawn.mock.calls[1]?.[0]).toEqual(['/bin/sh', '-l']);
  expect(f.spawn.mock.calls[1]?.[1].env).not.toHaveProperty('CODEX_HOME');
  expect(f.write).not.toHaveBeenCalled();
});
it('L20 AC 17: replays missed bytes, snapshots stale cursors, pauses on lag, resumes on cancellation and persists state', async () => {
  const f = fixture();
  const {
    value: { id },
  } = await f.service.createTerminal({ cols: 80, rows: 24 }, owner);
  expect(f.sessions.activeCount()).toBe(1);
  await f.service.resizeTerminal({ id, cols: 120, rows: 30 }, owner);
  expect(f.resize).toHaveBeenCalledWith({ cols: 120, rows: 30 });
  await f.service.renameTerminal({ id, title: 'renamed' }, owner);
  const controller = new AbortController();
  const client = await f.service.attachTerminal(
    { id, after: 0 },
    { ...owner, signal: controller.signal },
  );
  const first = client.next();
  f.children[0]?.output.write('hello');
  expect((await first).value).toMatchObject({
    type: 'items',
    cursor: 1,
    items: [{ data: 'hello' }],
  });
  for (let i = 0; i < 36; i++) {
    f.children[0]?.output.write('x'.repeat(65536));
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  expect(f.pause).toHaveBeenCalled();
  controller.abort();
  expect(f.resume).toHaveBeenCalled();
  const second = await f.service.attachTerminal({ id, after: 0 }, owner);
  expect((await second.next()).value).toMatchObject({
    type: 'snapshot',
    value: { data: 'screen' },
  });
  await second.return?.();
  await f.service.killTerminal({ id }, owner);
  expect(f.sessions.activeCount()).toBe(0);
  expect(f.sessions.current(id)).toMatchObject({ state: 'exited', title: 'renamed', cols: 120 });
  expect(() => f.service.writeTerminal({ id, data: 'a' }, owner)).toThrow();
  await f.service.closeTerminal({ id }, owner);
  expect(f.sessions.current(id)).toBeUndefined();
});
it('L20 AC 17: refuses a concurrent 65th start and frees a slot only on close', async () => {
  const f = fixture();
  const all = await Promise.allSettled(
    Array.from({ length: 65 }, () => f.service.createTerminal({ cols: 2, rows: 1 }, owner)),
  );
  expect(all.filter((r) => r.status === 'rejected')).toMatchObject([
    { reason: { code: 'terminal.limit' } },
  ]);
  const tabs = await f.service.listTerminals({}, owner);
  expect(tabs).toHaveLength(64);
  const [first] = tabs;
  if (!first) throw new Error();
  await f.service.closeTerminal({ id: first.id }, owner);
  await f.service.createTerminal({ cols: 1000, rows: 500 }, owner);
  expect(f.spawn).toHaveBeenCalledTimes(65);
});
it('L20 AC 33: no device can view or drive a sign-in, no unlisted variable reaches a process', async () => {
  const f = fixture();
  const device = { ...owner, principal: 'device:test' as const };
  const command = { cwd: '/fixture', argv: ['login'] as const, env: {} };
  const { id } = await f.sessions.spawnForSignIn(command);
  expect(await f.service.listTerminals({}, device)).toEqual([]);
  await expect(f.service.attachTerminal({ id }, device)).rejects.toMatchObject({
    code: 'rpc.forbidden',
  });
  expect(() => f.service.writeTerminal({ id, data: 'input' }, device)).toThrow();
  await expect(f.sessions.spawnForSignIn({ ...command, env: { UNLISTED: 'x' } })).rejects.toThrow();
  expect(f.spawn).toHaveBeenCalledOnce();
  expect(f.spawn.mock.calls[0]?.[1].env).toEqual({
    HOME: f.dir,
    SHELL: '/bin/sh',
    TERM: 'xterm-256color',
  });
});
it('L20 AC 17: redacts split fixture output and emits a final exit even after kill', async () => {
  const f = fixture();
  f.redactor.prime('t', ['fixture-mark']);
  const {
    value: { id },
  } = await f.service.createTerminal({ cols: 80, rows: 20 }, owner);
  const screen = await f.service.attachTerminal({ id, after: 0 }, owner);
  const read = screen.next();
  f.children[0]?.output.write('fixture-');
  const first = await read;
  f.children[0]?.output.write('mark');
  const second = await screen.next();
  expect(JSON.stringify([first, second])).not.toContain('"data":"mark"');
  await f.service.killTerminal({ id }, owner);
  expect((await screen.next()).value).toMatchObject({ items: [{ kind: 'exit' }] });
});
