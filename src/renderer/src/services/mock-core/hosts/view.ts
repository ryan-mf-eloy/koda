import type { HostDetailView, HostMetrics, HostView } from '@koda/contracts/views/hosts';
import type { MockKernel } from '../kernel';
import { statusOf, type MockHost } from './state';

/** A machine that does little, with numbers that move with the time. */
export function metricsOf(row: MockHost, kernel: MockKernel): HostMetrics | undefined {
  if (row.link.state !== 'online') return undefined;
  const total = row.capabilities?.memTotalBytes ?? null;
  const tick = Math.floor((kernel.now() - kernel.startedAt) / 5_000) % 7;
  return {
    cpuPct: 12 + tick * 3,
    memUsedBytes: total === null ? null : Math.round(total * (0.41 + tick / 100)),
    memTotalBytes: total,
    diskFreeBytes: 182_000_000_000,
    diskTotalBytes: 494_000_000_000,
    // PowerShell has no such number.
    load1: row.capabilities?.platform === 'windows' ? null : 1.2,
    at: kernel.iso(),
  };
}

export function hostView(row: MockHost, kernel: MockKernel): HostView {
  const { id, name, kind, runs } = row;
  if (kind === 'local') return { id, name, kind, status: 'online', activeRuns: runs };
  const { state, error } = row.link;
  const metrics = metricsOf(row, kernel);
  return {
    id,
    name,
    kind,
    address: row.address ?? row.sshConfigAlias ?? '',
    status: statusOf(row),
    mode: row.mode,
    linkState: state,
    coreState: row.mode === 'remote-core' ? 'installed' : 'none',
    ...(row.mode === 'remote-core'
      ? { autonomy: { enabled: row.autonomyOn, bootService: 'none' as const, installs: 0 } }
      : {}),
    activeRuns: runs,
    ...(row.lastSeenAt ? { lastSeenAt: row.lastSeenAt } : {}),
    ...(error ? { error: { key: error } } : {}),
    ...(metrics ? { metrics } : {}),
    ...(row.capabilities
      ? { sandbox: row.capabilities.sandbox, platform: row.capabilities.platform }
      : {}),
    ...(row.cleanupPending ? { cleanupPending: true } : {}),
    ...(row.archivedAt ? { archivedAt: row.archivedAt } : {}),
  };
}

export function detailView(row: MockHost, kernel: MockKernel, clientId: string): HostDetailView {
  const {
    runs: _runs,
    autonomyOn: _on,
    link,
    archivedAt: _at,
    cleanupPending: _pending,
    ...settings
  } = row;
  const { shownKey, prompt } = link;
  let mine: HostDetailView['prompt'];
  // Another window is not asked.
  if (prompt?.clientId === clientId) {
    const { clientId: _client, withdraw: _withdraw, ...asked } = prompt;
    mine = asked;
  }
  return structuredClone({
    ...settings,
    ...hostView(row, kernel),
    ...(shownKey ? { shownKey } : {}),
    ...(mine ? { prompt: mine } : {}),
  });
}
