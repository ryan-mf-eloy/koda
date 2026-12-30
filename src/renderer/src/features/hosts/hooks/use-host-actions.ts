import { useState } from 'react';
import { errorCode, runCommand, type HostView } from '@/services';
import { questionOfError, type HostQuestion } from '../lib/state';

/** Connects and disconnects one host, and says what the person has to answer first. */
export function useHostLink(host: HostView, onQuestion: (question: HostQuestion) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (path: 'hosts.connect' | 'hosts.disconnect') => {
    setPending(true);
    setError(undefined);
    try {
      await runCommand(path, { id: host.id as `hst_${string}` });
    } catch (cause) {
      const question = questionOfError(errorCode(cause));
      if (question) onQuestion(question);
      // The row says what the connection reports. This is for what never became a state of it.
      else setError(errorCode(cause) ?? 'core.internal');
    } finally {
      setPending(false);
    }
  };
  return {
    pending,
    error,
    connect: () => void run('hosts.connect'),
    disconnect: () => void run('hosts.disconnect'),
  };
}
