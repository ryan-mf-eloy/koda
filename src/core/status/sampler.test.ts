import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testKernel } from '../kernel/testing';
import type { ProcessSample } from '../processes';
import {
  BACKGROUND_MS,
  DETAIL_MS,
  MAX_WAIT_MS,
  SLOW_MS,
  createSampler,
  type Sampler,
} from './sampler';
import { CORE_PID, MIB, electron, fakeProbe, process } from './testing';

let t: ReturnType<typeof testKernel>;
let sampler: Sampler;
let tree: () => readonly ProcessSample[] | Promise<readonly ProcessSample[]>;
let table: ReturnType<typeof fakeProbe>;
let changes: number;
let online: boolean[];

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
async function pass(ms: number) {
  t.clock.advance(ms);
  await settle();
}

beforeEach(() => {
  t = testKernel();
  changes = 0;
  online = [];
  tree = () => [process(CORE_PID, 1, 10)];
  table = fakeProbe(() => tree());
  sampler = createSampler({
    clock: t.clock,
    logger: t.logger,
    probe: table.probe,
    owners: { running: () => [{ pid: 300, owner: 'terminal' }] },
    app: { read: () => Promise.resolve(electron([[1, 'Browser', 50, 0]])) },
    corePid: CORE_PID,
    cores: () => 4,
    changed: () => (changes += 1),
    online: (value) => online.push(value),
  });
});
afterEach(() => sampler.stop());

describe('process sampler (L22 §4.1)', () => {
  it('L22 AC 7 and 8: 15 s while visible, 2 s with the memory list, nothing when hidden', async () => {
    await pass(60_000);
    expect(table.seen.calls).toBe(0);

    sampler.setMode('background');
    await settle();
    expect(table.seen.calls).toBe(1);
    await pass(BACKGROUND_MS - 1);
    expect(table.seen.calls).toBe(1);
    await pass(1);
    expect(table.seen.calls).toBe(2);

    sampler.setMode('detail');
    await settle();
    expect(table.seen.calls).toBe(3);
    for (let i = 0; i < 5; i++) await pass(DETAIL_MS);
    expect(table.seen.calls).toBe(8);

    sampler.setMode('background');
    await pass(BACKGROUND_MS - 1);
    expect(table.seen.calls).toBe(8);
    await pass(1);
    expect(table.seen.calls).toBe(9);

    sampler.setMode('stopped');
    await pass(60_000);
    expect(table.seen.calls).toBe(9);
    expect(t.clock.pendingTimers()).toBe(0);
    expect(table.seen.closed).toBeGreaterThan(0);
    // The last values stay, with the time they are from.
    expect(sampler.current()?.memoryBytes).toBe(60 * MIB);
    expect(t.clock.now() - (sampler.sampledAt() ?? 0)).toBe(60_000);
  });

  it('asks for the Core and everything that Koda started', async () => {
    sampler.setMode('background');
    await settle();
    expect(table.seen.roots).toEqual([CORE_PID, 300]);
    expect(online).toEqual([true]);
  });

  it('L22 AC 20: two failures in a row make the values unknown and a success restores them', async () => {
    sampler.setMode('background');
    await settle();
    expect(sampler.current()?.memoryBytes).toBe(60 * MIB);
    tree = () => Promise.reject(new Error('no table'));
    await pass(BACKGROUND_MS);
    expect(sampler.current()?.memoryBytes).toBe(60 * MIB);
    await pass(BACKGROUND_MS);
    expect(sampler.current()).toBeNull();
    const before = changes;
    await pass(BACKGROUND_MS);
    expect(changes).toBe(before);
    tree = () => [process(CORE_PID, 1, 20)];
    await pass(BACKGROUND_MS);
    expect(sampler.current()?.memoryBytes).toBe(70 * MIB);
  });

  it('L22 §5.3: a slow pass is dropped and the next ones wait longer, up to a minute', async () => {
    tree = () => {
      t.clock.set(t.clock.now() + SLOW_MS + 1);
      return [process(CORE_PID, 1, 10)];
    };
    sampler.setMode('background');
    await settle();
    expect(sampler.current()).toBeNull();
    await pass(BACKGROUND_MS);
    expect(table.seen.calls).toBe(1);
    await pass(BACKGROUND_MS);
    expect(table.seen.calls).toBe(2);
    for (let i = 3; i < 7; i++) {
      await pass(MAX_WAIT_MS);
      expect(table.seen.calls).toBe(i);
    }
    tree = () => [process(CORE_PID, 1, 10)];
    await pass(MAX_WAIT_MS);
    expect(sampler.current()).not.toBeNull();
    await pass(BACKGROUND_MS);
    expect(table.seen.calls).toBe(8);
  });

  it('a pass that is running when the last window hides changes nothing afterwards', async () => {
    let finish: (rows: ProcessSample[]) => void = () => undefined;
    tree = () => new Promise((resolve) => (finish = resolve));
    sampler.setMode('background');
    await settle();
    sampler.setMode('stopped');
    finish([process(CORE_PID, 1, 10)]);
    await settle();
    expect(sampler.current()).toBeNull();
    expect(changes).toBe(0);
    expect(t.clock.pendingTimers()).toBe(0);
  });

  it('one sample on request starts no timer', async () => {
    await sampler.once();
    expect(sampler.current()).not.toBeNull();
    expect(t.clock.pendingTimers()).toBe(0);
  });
});
