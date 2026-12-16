import { Readable } from 'node:stream';
import { expect, it } from 'vitest';
import { FakeClock } from '../../kernel';
import type { StreamingSpawner } from '../ports';
import { fakeSpawner } from '../testing';
import { spawnLocal } from './process';

const options = { cwd: '/isolated', env: {}, timeoutMs: 0, signal: new AbortController().signal };

it('L08 §5.7: binary readers receive stdout only and stderr drains without entering the result', async () => {
  const bytes = Buffer.from([0, 255, 1, 0]);
  const stderr = Readable.from([Buffer.alloc(128 * 1024)]);
  const { spawner } = fakeSpawner((child) => {
    child.emit('merged diagnostic');
    child.exit(0);
  });
  const pipes: StreamingSpawner = {
    async spawn(request) {
      return { ...(await spawner.spawn(request)), stdout: Readable.from([bytes]), stderr };
    },
  };
  const proc = await spawnLocal(pipes, new FakeClock(), ['git'], { ...options, stdoutOnly: true });
  const output: Uint8Array[] = [];
  for await (const chunk of proc.output) output.push(chunk);
  expect(Buffer.concat(output)).toEqual(bytes);
  expect(stderr.readableEnded).toBe(true);
});

it('keeps merged output by default but refuses binary reads on a merged-only backend', async () => {
  const { spawner, children } = fakeSpawner((child) => {
    child.emit('merged');
    child.exit(0);
  });
  const proc = await spawnLocal(spawner, new FakeClock(), ['git'], options);
  const output: Uint8Array[] = [];
  for await (const chunk of proc.output) output.push(chunk);
  expect(Buffer.concat(output).toString()).toBe('merged');
  await expect(
    spawnLocal(spawner, new FakeClock(), ['git'], { ...options, stdoutOnly: true }),
  ).rejects.toMatchObject({ code: 'tool.unavailable' });
  expect(children.at(-1)?.signals).toContain('SIGKILL');
});
