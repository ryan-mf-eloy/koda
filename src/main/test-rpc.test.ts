import { describe, expect, it, vi } from 'vitest';
import { exposeTestRpc } from './test-rpc';

describe('main test RPC hook', () => {
  it('is absent unless the build has test hooks, and asks for no port', () => {
    delete (globalThis as { kodaTestRpc?: unknown }).kodaTestRpc;
    const source = vi.fn();
    exposeTestRpc(source, false);
    expect((globalThis as { kodaTestRpc?: unknown }).kodaTestRpc).toBeUndefined();
    expect(source).not.toHaveBeenCalled();
  });

  it('asks for one port lazily, on the first call', () => {
    const source = vi.fn();
    exposeTestRpc(source, true);
    expect(source).not.toHaveBeenCalled();
    const call = (globalThis as { kodaTestRpc?: (p: string, i: unknown) => Promise<unknown> })
      .kodaTestRpc;
    expect(typeof call).toBe('function');
    void call?.('system.ping', {});
    void call?.('system.ping', {});
    expect(source).toHaveBeenCalledTimes(1);
    delete (globalThis as { kodaTestRpc?: unknown }).kodaTestRpc;
  });
});
