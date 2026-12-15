import { describe, expect, it, vi } from 'vitest';
import { decideQuit, holdOsShutdown, OS_SHUTDOWN_DEADLINE_MS, type QuitTrigger } from './quit-gate';

describe('OS shutdown (L01 §5.5)', () => {
  it('holds the shutdown and runs the gate, which drains for 5 s with no dialog', () => {
    const preventDefault = vi.fn();
    const triggers: QuitTrigger[] = [];
    holdOsShutdown({ preventDefault }, (trigger) => {
      triggers.push(trigger);
      return Promise.resolve();
    });
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(triggers).toEqual(['os-shutdown']);
    // Without an event object (older Electron) the drain still runs.
    holdOsShutdown(undefined, (trigger) => {
      triggers.push(trigger);
      return Promise.resolve();
    });
    expect(triggers).toEqual(['os-shutdown', 'os-shutdown']);
    const busy = {
      runningRuns: 2,
      waitingRuns: 0,
      queuedRuns: 0,
      heldRuns: 0,
      activeTerminals: 0,
      activeComputerUse: false,
      keepAwake: true,
    };
    expect(
      decideQuit({ trigger: 'os-shutdown', activity: busy, confirmClose: true, platform: 'linux' }),
    ).toEqual({ kind: 'drain', reason: 'os-shutdown', deadlineMs: OS_SHUTDOWN_DEADLINE_MS });
  });
});
