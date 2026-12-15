import type { EgressRequest } from '../../engine';

/**
 * Blocked hosts per run, each asked about once per run: P reports them while the command runs;
 * the driver takes them once the step's calls have ended.
 */
export function egressCollector() {
  const pending = new Map<string, EgressRequest[]>();
  const asked = new Map<string, Set<string>>();
  return {
    add(runId: string, request: EgressRequest) {
      const seen = asked.get(runId) ?? new Set<string>();
      if (seen.has(request.host)) return;
      seen.add(request.host);
      asked.set(runId, seen);
      pending.set(runId, [...(pending.get(runId) ?? []), request]);
    },
    take(runId: string): EgressRequest[] {
      const out = pending.get(runId) ?? [];
      pending.delete(runId);
      return out;
    },
  };
}
