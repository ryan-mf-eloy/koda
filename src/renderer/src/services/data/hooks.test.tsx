import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureId } from '../mock-core';
import {
  BANNER_DELAY_MS,
  DataLayerProvider,
  useCommand,
  useQuery,
  useReconnectingBanner,
} from './hooks';
import { createHarness, type Harness } from './test-harness';

const nova = fixtureId('agt', 'nova');

function wrapperFor(h: Harness) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <DataLayerProvider layer={h.layer}>{children}</DataLayerProvider>;
  };
}

const flush = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('hooks (L30 §3)', () => {
  it('L30 AC 6: two components with useQuery(agents.get) produce one request', async () => {
    const h = createHarness();
    await flush();
    const wrapper = wrapperFor(h);
    const a = renderHook(() => useQuery('agents.get', { id: nova }), { wrapper });
    const b = renderHook(() => useQuery('agents.get', { id: nova }), { wrapper });
    await flush();
    expect(h.callsTo('agents.get')).toHaveLength(1);
    expect(a.result.current.status).toBe('ready');
    expect(b.result.current.data?.id).toBe(nova);
    a.unmount();
    b.unmount();
    const c = renderHook(() => useQuery('agents.get', { id: nova }), { wrapper });
    expect(c.result.current.status).toBe('ready');
    await flush();
    expect(h.callsTo('agents.get')).toHaveLength(1);
  });

  it('useQuery select maps the data', async () => {
    const h = createHarness();
    await flush();
    const { result } = renderHook(
      () => useQuery('agents.get', { id: nova }, { select: (agent) => agent.name }),
      { wrapper: wrapperFor(h) },
    );
    await flush();
    expect(result.current.data).toBe('Nova');
  });

  it('useCommand reports pending, then saved for 1.5 s', async () => {
    const h = createHarness();
    await flush();
    const { result } = renderHook(() => useCommand('agents.pause'), { wrapper: wrapperFor(h) });
    await act(async () => {
      await result.current.run({ id: nova });
    });
    expect(result.current.state).toBe('saved');
    await flush(1_500);
    expect(result.current.state).toBe('idle');
  });

  it('L30 AC 14: no banner for a reconnect under 1 s; a banner for one that takes 1.5 s', async () => {
    const h = createHarness();
    await flush();
    const { result } = renderHook(() => useReconnectingBanner(), { wrapper: wrapperFor(h) });
    expect(result.current).toBe(false);

    act(() => h.transport.close());
    await flush(BANNER_DELAY_MS - 100);
    expect(result.current).toBe(false);
    act(() => h.transport.open(h.client, 2));
    await flush(1_000);
    expect(result.current).toBe(false);

    act(() => h.transport.close());
    await flush(1_500);
    expect(result.current).toBe(true);
    act(() => h.transport.open(h.client, 3));
    await flush(100);
    expect(result.current).toBe(false);
  });

  it('L30 AC 14: ?fail=core keeps the mock transport reconnecting, so the banner shows', async () => {
    const { createMockTransport } = await import('../mock-core');
    const { DataLayer } = await import('./data-layer');
    const transport = createMockTransport({ params: new URLSearchParams('fail=core') });
    const layer = new DataLayer({
      transport,
      target: 'web',
      newId: () => '01JM0CK0000000000000000001',
    });
    layer.start();
    const { result } = renderHook(() => useReconnectingBanner(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <DataLayerProvider layer={layer}>{children}</DataLayerProvider>
      ),
    });
    expect(layer.connection.current.state).toBe('connecting');
    await flush(1_500);
    expect(layer.connection.current.state).toBe('reconnecting');
    expect(result.current).toBe(true);
  });
});
