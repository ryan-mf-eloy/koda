import { it, expect, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import { FakeClock } from '../../kernel';
import type { StreamingProcess, StreamingSpawner } from '../ports';
import { desktopListeners } from './terminal-listeners';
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
