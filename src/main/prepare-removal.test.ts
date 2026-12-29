import { describe, expect, it, vi } from 'vitest';
import { FakeMainClock } from './fake-core.test-support';
import { prepareRemoval, removalFlags, type PrepareRemoval } from './prepare-removal';

function setup(over: Partial<Parameters<typeof prepareRemoval>[0]> = {}) {
  const clock = new FakeMainClock();
  const lines: string[] = [];
  const order: string[] = [];
  const call = vi.fn<PrepareRemoval>(async () => {
    order.push('call');
    return { steps: [{ key: 'removal.wake', ok: true }] };
  });
  const run = prepareRemoval({
    clock,
    wipeData: true,
    available: true,
    lock: () => true,
    connect: async () => {
      order.push('core');
      return call;
    },
    stop: async () => void order.push('stop'),
    print: (line) => void lines.push(line),
    ...over,
  });
  return { clock, lines, order, call, run };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('--prepare-removal', () => {
  it('is read from the command line only as a whole word', () => {
    expect(removalFlags(['Koda.exe'])).toBeUndefined();
    expect(removalFlags(['Koda.exe', '--prepare-removal=no'])).toBeUndefined();
    expect(removalFlags(['Koda.exe', '--wipe-data'])).toBeUndefined();
    expect(removalFlags(['Koda.exe', '--prepare-removal'])).toEqual({ wipeData: false });
    expect(removalFlags(['Koda.exe', '--prepare-removal', '--wipe-data'])).toEqual({
      wipeData: true,
    });
  });

  it('L01 AC 35: starts the Core, runs the clean-up, prints each step and exits 0', async () => {
    const t = setup();
    expect(await t.run).toBe(0);
    expect(t.order).toEqual(['core', 'call', 'stop']);
    expect(t.call).toHaveBeenCalledWith({ wipeData: true, forgetHosts: false });
    expect(t.lines).toEqual(['removal.wake: ok']);
  });

  it('L01 AC 35: a step that failed, an error and an odd answer exit 1', async () => {
    const answers: PrepareRemoval[] = [
      async () => ({
        steps: [
          { key: 'a', ok: true },
          { key: 'b', ok: false },
        ],
      }),
      async () => ({ steps: 'all' }),
      () => Promise.reject(new Error('/home/canary')),
    ];
    for (const answer of answers) {
      const t = setup({ connect: async () => answer });
      expect(await t.run).toBe(1);
      expect(t.order).toEqual(['stop']);
      expect(t.lines.join()).not.toContain('canary');
    }
  });

  it('L01 AC 35: gives up in time for the Core to stop within 60 s', async () => {
    const t = setup({ connect: () => new Promise(() => undefined) });
    await settle();
    expect(t.order).toEqual([]);
    t.clock.advance(55_000);
    expect(await t.run).toBe(1);
    expect(t.lines).toEqual(['prepare-removal: timed out']);
    expect(t.order).toEqual(['stop']);
  });

  it('L01 AC 35: starts nothing beside a running Koda, nor without the procedure of L29', async () => {
    for (const over of [{ lock: () => false }, { available: false }]) {
      const t = setup(over);
      expect(await t.run).toBe(1);
      expect(t.order).toEqual([]);
      expect(t.lines).toHaveLength(1);
    }
  });
});
