import type { StatusSnapshotEntity } from '@koda/contracts/entities/status';
import type { TerminalSessions } from '../../terminals';

const limit = 50;
const maxLabel = 80;
export function terminalStatus(
  sessions: Pick<TerminalSessions, 'listeners' | 'onPortsChanged' | 'activeCount'>,
  nameOf: (id: string) => string | undefined,
) {
  return {
    activeCount: sessions.activeCount,
    onPortsChanged: sessions.onPortsChanged,
    ports() {
      const samples = sessions.listeners();
      if (samples === null) return null;
      type Port = NonNullable<StatusSnapshotEntity['ports']>[number];
      const visible = new Map<number, Port>();
      for (const sample of samples) {
        if (sample.hostId) continue;
        const name = sample.worktreeId && nameOf(sample.worktreeId);
        for (const item of sample.ports) {
          if (item.state !== 'listening' || visible.has(item.port)) continue;
          const label = name ? item.label + ' · ' + name : item.label;
          visible.set(item.port, {
            port: item.port,
            label: label.slice(0, maxLabel),
            pid: item.pid ?? null,
            hostId: null,
          });
        }
      }
      return [...visible.values()].sort((a, b) => a.port - b.port).slice(0, limit);
    },
  };
}
