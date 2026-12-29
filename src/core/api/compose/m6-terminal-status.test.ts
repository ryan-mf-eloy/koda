import { expect, it, vi } from 'vitest';
import { testKernel } from '../../kernel/testing';
import { terminalStatus } from './m6-terminal-status';

it('L20 AC 18 / L22 §5.4: list local listening ports once, retain worktree context and cap sorted rows', () => {
  const { ids } = testKernel();
  const worktreeId = ids.next('wtr');
  const rows = Array.from({ length: 55 }, (_, i) => ({
    port: 1055 - i,
    label: 'server',
    pid: 30,
    state: 'listening' as const,
  }));
  const view = terminalStatus(
    {
      activeCount: () => 2,
      onPortsChanged: vi.fn(),
      listeners: () => [
        { worktreeId, ports: rows },
        { ports: [...rows, { port: 123, label: 'stale', state: 'unavailable' }] },
        { hostId: ids.next('hst'), ports: [{ port: 512, state: 'listening', label: 'remote' }] },
      ],
    },
    (id) => (id === worktreeId ? 'fix' : undefined),
  );
  expect(view.activeCount()).toBe(2);
  const ports = view.ports();
  expect(ports).toHaveLength(50);
  expect(ports?.[0]).toEqual({ port: 1001, label: 'server · fix', pid: 30, hostId: null });
  expect(ports?.at(-1)?.port).toBe(1050);
});

it('L22 AC 11: names the worktree of a port and lists IPv4 and IPv6 once, without a probe', () => {
  const { ids } = testKernel();
  const worktreeId = ids.next('wtr');
  const listeners = vi.fn(() => [
    {
      worktreeId,
      ports: [
        { port: 5173, label: 'vite', pid: 7, state: 'listening' as const },
        { port: 5173, label: 'vite', pid: 7, state: 'listening' as const },
      ],
    },
  ]);
  const view = terminalStatus({ activeCount: () => 1, onPortsChanged: vi.fn(), listeners }, (id) =>
    id === worktreeId ? 'login-fix' : undefined,
  );
  expect(listeners).not.toHaveBeenCalled();
  expect(view.ports()).toEqual([{ port: 5173, label: 'vite · login-fix', pid: 7, hostId: null }]);
  expect(listeners).toHaveBeenCalledOnce();
});
