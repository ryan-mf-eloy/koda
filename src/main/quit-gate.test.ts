import { describe, expect, it, vi } from 'vitest';
import {
  requestQuitDecision,
  readQuitActivity,
  decideQuit,
  holdOsShutdown,
  OS_SHUTDOWN_DEADLINE_MS,
  type QuitTrigger,
} from './quit-gate';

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

describe('L01 AC 7: current activity at quit', () => {
  const idle = {
    runningRuns: 0,
    waitingRuns: 0,
    queuedRuns: 0,
    heldRuns: 0,
    activeTerminals: 0,
    activeComputerUse: false,
    keepAwake: false,
  };
  const busy = { ...idle, runningRuns: 1 };
  it.each([
    [busy, idle, 'drain'],
    [idle, busy, 'ask'],
  ] as const)('rechecks a delayed count (%o → %o)', async (previous, current, expected) => {
    const callCore = vi.fn(async () => current);
    const decision = await requestQuitDecision(
      'quit',
      'linux',
      { activity: previous, callCore },
      async () => true,
    );
    expect(callCore).toHaveBeenCalledWith('activity.read', {}, 2_000);
    expect(decision.kind).toBe(expected);
  });
  it('does not prompt when the user opted out of close confirmation', async () => {
    const source = { activity: idle, callCore: async () => busy };
    const decision = await requestQuitDecision('quit', 'linux', source, async () => false);
    expect(decision.kind).toBe('drain');
  });
  it('a last-window close keeps a newly held run', async () => {
    const confirm = vi.fn(async () => true);
    const source = { activity: idle, callCore: async () => ({ ...idle, heldRuns: 1 }) };
    const decision = await requestQuitDecision('last-window-closed', 'linux', source, confirm);
    expect(confirm).not.toHaveBeenCalled();
    expect(decision.kind).toBe('stay-alive');
  });
  it('never delays OS shutdown for either read', async () => {
    const read = vi.fn(async () => true);
    await expect(
      requestQuitDecision('os-shutdown', 'linux', { activity: busy, callCore: read }, read),
    ).resolves.toEqual({
      kind: 'drain',
      reason: 'os-shutdown',
      deadlineMs: OS_SHUTDOWN_DEADLINE_MS,
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps the latest trusted push when the sample is absent or malformed', async () => {
    const source = { activity: idle, callCore: vi.fn(async (): Promise<unknown> => null) };
    const pending = readQuitActivity(source);
    source.activity = busy;
    await expect(pending).resolves.toEqual(busy);
    source.callCore.mockRejectedValueOnce(new Error('core.host_timeout'));
    await expect(readQuitActivity(source)).resolves.toEqual(busy);
  });
});
