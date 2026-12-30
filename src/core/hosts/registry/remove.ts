import type { Clock, IdGenerator } from '../../kernel';
import { createHostRemoval } from '../install';
import { POSIX_COMMAND, runScript, WINDOWS_COMMAND, windowsLine } from '../script';
import type { RemoveFromHost } from './deps';

/** Removes the folder of this desktop on a host, and what no other desktop shares (§5.23). */
export function removeOverLink(deps: {
  clock: Clock;
  ids: IdGenerator;
  /** Whether Koda may run there. A running one keeps its folder (R4663). */
  hasCore(hostId: string): boolean;
}): RemoveFromHost {
  const removal = createHostRemoval(deps);
  return async (link, signal) => {
    const { namespace } = link;
    const windows = link.platform === 'windows';
    const host = {
      namespace,
      ...(windows ? { target: 'win32-x64' as const } : {}),
      script: (text: string, options: { timeoutMs: number; signal: AbortSignal }) =>
        windows
          ? runScript(link.exec, WINDOWS_COMMAND, windowsLine(text), options, deps.clock)
          : runScript(link.exec, POSIX_COMMAND, text, options, deps.clock),
    };
    // First, so that nothing starts the Core again behind the stop.
    if (deps.hasCore(link.hostId)) {
      await removal.removeBoot(host, signal);
      await removal.stopCore(host, signal);
    }
    await removal.removeNamespace(host, signal);
  };
}
