import type { TaskMeta } from 'vitest';
import type { KodaErrorCode } from '@koda/contracts/errors';

export type Leg = 'mock' | 'real';
export interface Observation {
  leg: Leg;
  path: string;
  result: 'missing' | 'pending' | 'output' | 'open' | 'frame' | 'empty' | 'error';
  code?: KodaErrorCode;
}
export interface ContractMeta extends TaskMeta {
  rpcCalls?: Observation[];
  rpcPaths?: string[];
}
export interface RunCase {
  file: string;
  state: 'passed' | 'failed' | 'pending' | 'skipped' | 'setup';
  calls: Observation[];
}

// L28 §5.4. These are the only registered commands awaiting M4 in this contract.
export const deferred = new Set(['storage.importAgents', 'storage.recount']);

function cell(cases: RunCase[], path: string, leg: Leg) {
  const files = new Set<string>();
  const errors = new Set<string>();
  const counts = { called: 0, validated: 0, frames: 0, open: 0, empty: 0, setup: 0, ignored: 0 };
  for (const row of cases) {
    for (const call of row.calls) {
      if (call.leg !== leg || call.path !== path || call.result === 'missing') continue;
      if (row.state !== 'passed') {
        if (row.state === 'setup') counts.setup++;
        else counts.ignored++;
        continue;
      }
      files.add(row.file);
      counts.called++;
      if (call.result === 'output' || call.result === 'frame') counts.validated++;
      if (call.result === 'frame') counts.frames++;
      if (call.result === 'open') counts.open++;
      if (call.result === 'empty') counts.empty++;
      if (call.code) errors.add(call.code);
    }
  }
  return { ...counts, files: [...files].sort(), errors: [...errors].sort() };
}

export function coverageRows(paths: Iterable<string>, cases: RunCase[]) {
  return [...paths].sort().map((path) => ({
    path,
    mock: cell(cases, path, 'mock'),
    real: cell(cases, path, 'real'),
  }));
}

type Cell = ReturnType<typeof cell>;

/** A domain rejection is a case. A connection failure or an unread stream proves no shape. */
export function answered(data: Cell): boolean {
  return (
    data.validated > 0 ||
    data.errors.some((code) => code !== 'core.internal' && code !== 'core.unavailable')
  );
}
