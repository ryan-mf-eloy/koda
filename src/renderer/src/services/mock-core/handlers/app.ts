import { fail, optionalKey, result, str } from '../kernel';
import { MOCK_SETTINGS_ENV } from '../settings-defaults';
import type { MockHandlers } from './types';

const PURPOSE_KEYS: Record<string, string> = {
  workspace: 'workspaceFolder',
  worktrees: 'git.worktreePath',
  projects: 'git.projectsFolder',
};

/** Folders the browser stand-in for the OS dialog offers, in turn (a browser has no picker). */
const PICKS = ['Koda', 'Projects/acme', 'Developer/koda-workspace'];

/**
 * `app.chooseFolder` (L26 §3): the Core opens the OS folder dialog at the current value and
 * returns the chosen path without storing it. The mock answers as if the user picked the next of
 * `PICKS` after the current value.
 */
export const appHandlers: MockHandlers = {
  'app.chooseFolder': (input, ctx) =>
    ctx.kernel.once(optionalKey(input), 'app.chooseFolder', () => {
      const key = PURPOSE_KEYS[str(input, 'purpose')];
      if (!key) fail('rpc.invalid_input', 'purpose');
      const home = String(MOCK_SETTINGS_ENV.homeDir);
      const paths = PICKS.map((pick) => `${home}/${pick}`);
      const current = paths.indexOf(String(ctx.state.setting(key)));
      const path = paths[(current + 1) % paths.length] ?? home;
      return result({ path }, ctx.kernel.head);
    }),
};
