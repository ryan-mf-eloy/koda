import { expect, it, vi, onTestFinished } from 'vitest';
import { TerminalViewSchema } from '@koda/contracts/entities/terminals';
import { defaultRoutes, startFakeProviderServer } from '../../../../test/fake-provider-http';
import { signInPeer } from '../../../../test/fixtures/m6-host-login';
import { KodaError } from '../../kernel';
import * as runtimes from '../../runtimes';
import { desktopFixture } from './m4-fixture';
import * as terminalArea from './terminals';

const desktop = desktopFixture(() => startFakeProviderServer([...defaultRoutes]));

it.each(['claude-cli', 'codex'] as const)(
  'L05 AC 29, L20 AC 38: %s shows busy callback ports on its live desktop terminal and retires them separately',
  async (kind) => {
    const { kernel, host, caller } = await signInPeer(kind);
    const terminals = vi.spyOn(terminalArea, 'composeTerminals').mockReturnValueOnce(host.sessions);
    const installs = vi.spyOn(runtimes, 'createRuntimeInstalls');
    onTestFinished(() => {
      terminals.mockRestore();
      installs.mockRestore();
    });
    const app = await desktop();
    const ports = installs.mock.calls.find(([deps]) => deps.terminals === host.sessions)?.[0];
    if (!ports?.signInNotice || !ports.signInNoticeCleared)
      throw new Error('Missing sign-in notice delivery');
    // Keep the production callbacks while providing the host and its PTY from the isolated peer.
    host.deps.signInNotice = ports.signInNotice;
    host.deps.signInNoticeCleared = ports.signInNoticeCleared;
    const id = await host.start();
    const read = async () => (await app.client.code.listTerminals({})).find((row) => row.id === id);
    const both = [1455, 65535];
    for (const port of both) {
      host.forward.mockRejectedValueOnce(new KodaError('runtime.sign_in_port_busy'));
      host.observations.push(host.listener(port, '::1', 314));
    }
    const before = kernel.feed.head();
    await host.tick();
    const expected = both.map((port) => ({
      code: 'runtime.sign_in_port_busy' as const,
      params: {
        port,
        ...(kind === 'codex' ? { deviceCommand: 'codex login --device-auth' as const } : {}),
      },
    }));
    const [first] = expected;
    if (!first) throw new Error('Missing callback fixture');
    const row = await read();
    expect(row?.signInNotices).toEqual(expected);
    expect(kernel.feed.head()).toBeGreaterThan(before);
    const seq = kernel.feed.head();
    ports.signInNotice({ terminalId: id, ...first });
    expect(kernel.feed.head()).toBe(seq);
    expect(
      await host.sessions.service.listTerminals({}, { ...caller, principal: 'device:peer' }),
    ).toEqual([]);
    for (const params of [{ port: 0 }, { port: 65536 }, { port: 1455, deviceCommand: 'unknown' }]) {
      expect(
        TerminalViewSchema.safeParse({
          ...row,
          signInNotices: [{ code: 'runtime.sign_in_port_busy', params }],
        }).success,
      ).toBe(false);
    }
    expect(TerminalViewSchema.safeParse({ ...row, kind: 'user' }).success).toBe(false);
    expect(TerminalViewSchema.safeParse({ ...row, signInNotices: [first, first] }).success).toBe(
      false,
    );
    host.forward.mockRejectedValueOnce(new KodaError('runtime.sign_in_port_busy'));
    await host.tick();
    expect((await read())?.signInNotices).toEqual([first]);
    expect(kernel.feed.head()).toBeGreaterThan(seq);
    host.finish(1);
    await host.tick(0);
    ports.signInNotice({ terminalId: id, ...first });
    expect(await read()).toMatchObject({ state: 'exited' });
    expect((await read())?.signInNotices).toBeUndefined();
    expect(host.write).not.toHaveBeenCalled();
    expect(host.put).not.toHaveBeenCalled();
  },
);
