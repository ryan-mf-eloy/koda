import { KodaError, type Clock, type IdGenerator } from '../../kernel';
import { createHostRemoval } from '../install';
import { POSIX_COMMAND, runScript } from '../script';
import type { RemoveFromHost } from './deps';

/** Removes the folder of this desktop on a POSIX host, and what no other desktop shares (§5.23). */
export function removeOverLink(deps: { clock: Clock; ids: IdGenerator }): RemoveFromHost {
  const removal = createHostRemoval(deps);
  return async (link, signal) => {
    // The Windows driver brings its own (L24b §5.30).
    if (link.platform === 'windows') throw new KodaError('host.unsupported_platform');
    const { namespace } = link;
    await removal.removeNamespace(
      {
        namespace,
        script: (text, options) => runScript(link.exec, POSIX_COMMAND, text, options, deps.clock),
      },
      signal,
    );
  };
}
