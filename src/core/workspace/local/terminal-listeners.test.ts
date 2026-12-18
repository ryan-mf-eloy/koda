import { it, expect, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { FakeClock } from '../../kernel';
import type { StreamingProcess, StreamingSpawner } from '../ports';
import { desktopListeners } from './terminal-listeners';
import { fakeSpawner } from '../testing';
function helper(name: 'darwin' | 'win32') {
  const processes: PassThrough[] = [];
  const write = vi.fn();
  const kill = vi.fn();
  const spawner: StreamingSpawner = {
    async spawn({ command }) {
      const output = new PassThrough();
      processes.push(output);
      if (command === '/bin/ps') output.end('12 1\n13 12\n14 1\n');
      if (command === '/usr/sbin/lsof')
        output.end('p14\ncprivate\nn*:1234\np13\ncvite\nn127.0.0.1:5123\n');
      const proc: StreamingProcess = {
        processId: 'test',
        pid: 1,
        pgid: null,
        output,
        write,
        kill,
        endInput: vi.fn(),
        stdin: null,
        stdout: null,
        stderr: null,
        stop: async () => ({ escalated: false }),
        exited: new Promise((resolve) =>
          output.on('end', () => resolve({ exitCode: 0, signal: null })),
        ),
      };
      return proc;
    },
  };
  return {
    processes,
    kill,
    write,
    probe: desktopListeners(name, spawner, new FakeClock(), {}, '/'),
  };
}
it('L20 AC 18: close after timeout joins the Windows helper until process cleanup completes', async () => {
  const clock = new FakeClock();
  const { spawner, children } = fakeSpawner(() => {});
  let release!: () => void;
  const cleanup = new Promise<void>((resolve) => (release = resolve));
  const probe = desktopListeners(
    'win32',
    {
      async spawn(req) {
        const proc = await spawner.spawn(req);
        return { ...proc, exited: proc.exited.finally(() => cleanup) };
      },
    },
    clock,
    {},
    '/',
  );
  const reading = expect(probe.sample([12])).rejects.toMatchObject({ code: 'tool.unavailable' });
  await new Promise<void>((resolve) => setImmediate(resolve));
  clock.advance(8000);
  const joined = vi.fn();
  const closing = probe.close().then(joined);
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(children[0]?.signals).toEqual(['SIGKILL']);
    expect(joined).not.toHaveBeenCalled();
  } finally {
    release();
    await Promise.all([reading, closing]);
  }
  expect(joined).toHaveBeenCalledOnce();
});

it('L20 AC 18: a late macOS process listing cannot launch lsof after close', async () => {
  const { spawner, children } = fakeSpawner((child) => {
    if (child.request.command === '/usr/sbin/lsof') child.exit(1);
  });
  const probe = desktopListeners('darwin', spawner, new FakeClock(), {}, '/');
  const reading = probe.sample([12]);
  await new Promise<void>((resolve) => setImmediate(resolve));
  children[0]?.emit('12 1\n');
  children[0]?.exit(0);
  await probe.close();
  await expect(reading).rejects.toMatchObject({ code: 'tool.unavailable' });
  expect(children.map((child) => child.request.command)).toEqual(['/bin/ps']);
});

it('L20 AC 18: timeout without an explicit close still releases the Windows helper', async () => {
  const clock = new FakeClock();
  const { spawner, children } = fakeSpawner(() => {});
  const probe = desktopListeners('win32', spawner, clock, {}, '/');
  const reading = probe.sample([12]);
  await new Promise<void>((resolve) => setImmediate(resolve));
  clock.advance(7999);
  expect(children[0]?.signals).toEqual([]);
  clock.advance(1);
  await expect(reading).rejects.toMatchObject({ code: 'tool.unavailable' });
  expect(children[0]?.signals).toEqual(['SIGKILL']);
});

it('L20 AC 18: macOS filters lsof by descendant PID, even if the helper returns more', async () => {
  const { probe } = helper('darwin');
  expect(await probe.sample([12])).toEqual([{ pid: 13, label: 'vite', port: 5123 }]);
});
it('L20 AC 18: Windows keeps a single helper and closes it when idle', async () => {
  const { probe, processes, kill, write } = helper('win32');
  for (const records of [[{ pid: 12, port: 4321, label: 'node' }], []]) {
    const pending = probe.sample([12]);
    await new Promise<void>((resolve) => setImmediate(resolve));
    processes[0]?.write(JSON.stringify(records) + '\n');
    expect(await pending).toEqual(records);
  }
  expect(processes).toHaveLength(1);
  expect(write).toHaveBeenCalledTimes(2);
  probe.close();
  expect(kill).toHaveBeenCalled();
});
