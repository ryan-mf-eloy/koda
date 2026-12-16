import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import { promisify } from 'node:util';

/** Do not inherit the caller's repository, hooks or Git configuration in disposable repositories. */
export async function fixtureGit(root: string, ...args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['-C', root, ...args], {
    windowsHide: true,
    env: {
      PATH: process.env['PATH'],
      LC_ALL: 'C',
      HOME: root,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: devNull,
      GIT_TERMINAL_PROMPT: '0',
    },
  });
  return stdout;
}
