import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

/** Do not inherit the caller's repository, hooks or Git configuration in disposable repositories. */
export async function fixtureGit(root: string) {
  const config = join(dirname(root), 'empty-git-config');
  await writeFile(config, '', { mode: 0o600, flag: 'wx' });
  return async (...args: string[]) => {
    const { stdout } = await promisify(execFile)('git', ['-C', root, ...args], {
      windowsHide: true,
      env: {
        PATH: process.env['PATH'],
        LC_ALL: 'C',
        HOME: root,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: config,
        GIT_TERMINAL_PROMPT: '0',
      },
    });
    return stdout;
  };
}
