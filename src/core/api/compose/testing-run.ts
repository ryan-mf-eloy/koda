import { RUN_TERMINAL_STATES, type RunState } from '@koda/contracts/entities/session';
import type { Core } from './types';

const terminal = new Set<RunState>(RUN_TERMINAL_STATES);

export function terminalRun(core: Core, id: string, signal: AbortSignal): Promise<RunState> {
  signal.throwIfAborted();
  const status = core.db.conn.prepare('select status from runs where id=?').pluck();
  return new Promise((resolve, reject) => {
    const check = () => {
      const state = status.get(id) as RunState | undefined;
      if (state && !terminal.has(state)) return;
      close();
      if (state) resolve(state);
      else reject(new Error('Run disappeared before completion.'));
    };
    const off = core.bus.on('feed.appended', check);
    function abort() {
      close();
      reject(signal.reason);
    }
    function close() {
      off();
      signal.removeEventListener('abort', abort);
    }
    signal.addEventListener('abort', abort, { once: true });
    // A fast run can already be terminal when sessions.send returns.
    check();
  });
}
