import { fork } from 'node:child_process';
import { join } from 'node:path';

/** No inherited stdio or execArgv (in particular no inspector or loader). */
export function forkPtyHost(
  env: Readonly<Record<string, string>>,
  entry = join(import.meta.dirname, 'pty-host.js'),
) {
  const child = fork(entry, [], {
    env,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    serialization: 'advanced',
    execArgv: [],
  });
  const close = () => {
    if (child.connected) child.disconnect();
  };
  child.on('error', close);
  return {
    postMessage(data: unknown) {
      if (child.connected)
        child.send({ data }, (error) => {
          if (error) close();
        });
    },
    on(event: 'message' | 'close', listener: (value: unknown) => void) {
      child.on(event === 'close' ? 'disconnect' : 'message', listener);
    },
    close,
  };
}
