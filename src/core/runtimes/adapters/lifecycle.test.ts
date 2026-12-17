import { all } from './fixture';
import { describe, expect, it, vi } from 'vitest';
import { fixture } from './fixture';
import { createExternalRuntimes } from './index';

describe('L05 process generation', () => {
  it('L05 AC 9, 26, 44 — rejects weaker active sandbox and policy before dispatch', async () => {
    const {
      deps,
      peers: [p],
      start,
    } = fixture();
    p.input.mockImplementation(
      ({ method, id }) =>
        id !== undefined &&
        p.emit({
          id,
          result:
            method === 'initialize'
              ? {}
              : {
                  thread: { id: 'T' },
                  sandbox: { type: 'workspaceWrite' },
                  approvalPolicy: 'never',
                },
        }),
    );
    const registry = createExternalRuntimes(deps);
    await expect(registry.select('codex').start(start)).rejects.toMatchObject({
      code: 'runtime.blocked_by_policy',
    });
    expect(p.proc.kill).toHaveBeenCalled();
    expect(JSON.stringify(p.out)).not.toContain('turn/start');
    await registry.close();
  });
  it('L05 AC 6, 7, 16, 19, 20, 22, 25 — starts, records and resumes the same thread', async () => {
    const {
      deps,
      spawn,
      launch,
      peers: [p, q],
      start,
      turn,
    } = fixture();
    const registry = createExternalRuntimes(deps);
    const rt = registry.get('codex');
    launch.helper = { command: 'koda-hook', args: ['--socket', 'bridge.sock'] };
    launch.env = { CODEX_HOME: 'isolated' };
    const h = await rt.start({ ...start, drive: 'ssh-channel', hostId: 'host' });
    expect(spawn.mock.calls[0]?.[1]).toMatchObject({
      streaming: true,
      stdoutOnly: true,
      env: { CODEX_HOME: 'isolated' },
    });
    expect(h.externalId).toBe('T');
    expect(deps.established).toHaveBeenCalledOnce();
    p.exit();
    await vi.waitFor(() => expect(deps.lifecycle).toHaveBeenCalledTimes(2));
    await rt.send(h, turn);
    expect(q.out).toContainEqual(
      expect.objectContaining({
        method: 'thread/resume',
        params: expect.objectContaining({ threadId: 'T' }),
      }),
    );
    q.emit({
      method: 'turn/completed',
      params: { threadId: 'T', turn: { id: 'turn', status: 'completed' } },
    });
    expect((await all(rt.events(h))).map((e) => e.type)).toEqual([
      'turn.started',
      'turn.completed',
    ]);
    await registry.close();
    expect(deps.lifecycle).toHaveBeenCalledTimes(4);
  });
  it('L05 AC 11, 40 — reserves slots until actual exit, evicts only idle processes and escalates shutdown', async () => {
    const {
      clock,
      deps,
      start,
      turn,
      peers: [p, q],
    } = fixture();
    const registry = createExternalRuntimes(deps);
    const rt = registry.get('codex');
    const h = await rt.start(start);
    p.proc.kill.mockImplementation(() => {});
    await rt.send(h, turn);
    await rt.start({ ...start, agentId: 'b' });
    const h3 = await rt.start({ ...start, agentId: 'c' });
    expect(q.proc.kill).toHaveBeenCalled();
    await rt.send(h3, turn);
    await expect(rt.start({ ...start, agentId: 'd' })).rejects.toMatchObject({
      code: 'limit.reached',
    });
    await rt.interrupt(h, 'budget');
    clock.advance(4999);
    expect(p.proc.kill).not.toHaveBeenCalled();
    clock.advance(1);
    expect(p.proc.kill).toHaveBeenCalledWith('SIGTERM');
    clock.advance(5000);
    expect(p.proc.kill).toHaveBeenCalledWith('SIGKILL');
    p.exit();
    await registry.close();
  });
});
