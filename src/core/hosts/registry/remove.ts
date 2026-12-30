import { KodaError, type Clock, type IdGenerator } from '../../kernel';
import { createHostRemoval, NamespaceSchema } from '../install';
import { POSIX_COMMAND, runScript, WINDOWS_COMMAND, windowsLine } from '../script';
import { removeWindowsHost } from '../windows/open-script';
import type { RemoveFromHost } from './deps';

const REMOVE_MS = 120_000;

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
    if (link.platform === 'windows') {
      const mark = `koda-${deps.ids.ulid()}`;
      const text = windowsLine(removeWindowsHost(mark, NamespaceSchema.parse(namespace)));
      const options = { timeoutMs: REMOVE_MS, signal };
      const { stdout } = await runScript(link.exec, WINDOWS_COMMAND, text, options, deps.clock);
      const said = stdout.split(/\r?\n/).find((line) => line.startsWith(mark + ' '));
      if (said === `${mark} removed` || said === `${mark} last`) return;
      const reason = /^\S+ fail ([a-z_]{1,32})$/.exec(said ?? '')?.[1] ?? 'failed';
      throw new KodaError('host.install_failed', { params: { step: 'remove', reason } });
    }
    const host = {
      namespace,
      script: (text: string, options: { timeoutMs: number; signal: AbortSignal }) =>
        runScript(link.exec, POSIX_COMMAND, text, options, deps.clock),
    };
    if (deps.hasCore(link.hostId)) await removal.stopCore(host, signal);
    await removal.removeNamespace(host, signal);
  };
}
