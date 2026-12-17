import { expect, it, vi } from 'vitest';
import { migratedTestDb } from '../db/testing';
import { createDomainBus } from '../kernel';
import { createLocalWorkspace } from '../workspace';
import { createRedactor } from '../secrets';
import { monitorPorts } from './port-monitor';

it('L20 AC 18: hints cause a scoped resample, idle timers stop, unavailability is distinct', async () => {
  const f = migratedTestDb();
  const domainBus = createDomainBus();
  const sample = vi.fn(async (_pids?: readonly number[]) => [4321]);
  const workspace = createLocalWorkspace({
    clock: f.clock,
    guard: () => 'outside_scope',
    sandbox: 'unsandboxed',
    token: f.ids.ulid,
    trashDir: f.dir,
    platform: 'linux',
  });
  const monitor = monitorPorts({
    ...f,
    domainBus,
    workspace: () => ({ ...workspace, listListeningPorts: sample }),
    redactor: createRedactor(),
  });
  try {
    const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
    f.clock.advance(30000);
    expect(sample).not.toHaveBeenCalled();
    const handle = monitor.add('one', 123, {});
    await tick();
    expect(sample.mock.calls[0]?.[0]).toEqual([123]);
    expect(monitor.ports()).toEqual([4321]);
    sample.mockResolvedValueOnce([]);
    handle.hint('http://local');
    handle.hint('host:8080');
    await tick();
    expect(monitor.ports()).toEqual([]);
    sample.mockRejectedValueOnce(new Error());
    f.clock.advance(3000);
    await tick();
    expect(monitor.ports()).toBeNull();
    handle.remove();
    await tick();
    expect(monitor.ports()).toEqual([]);
    const count = sample.mock.calls.length;
    f.clock.advance(30000);
    expect(sample).toHaveBeenCalledTimes(count);
  } finally {
    await monitor.close();
    f.close();
  }
});
