import { useState } from 'react';
import { useCommand } from '@/services';
import { treeInput } from '@/services/code';
import type { CommandFailure } from '../shared/CommandError';

const PATHS_PER_COMMAND = 5000;
export type IndexActions = ReturnType<typeof useIndexActions>;
export function useIndexActions(id: string) {
  const stage = useCommand('code.stage');
  const unstage = useCommand('code.unstage');
  const discard = useCommand('code.discard');
  const [last, setLast] = useState<'stage' | 'unstage' | 'discard'>();
  const commands = { stage, unstage, discard };
  const busy = Object.values(commands).some((cmd) => cmd.state === 'pending');
  const error: CommandFailure = last ? commands[last].error : undefined;
  async function apply(kind: keyof typeof commands, paths: string[]) {
    if (busy) return;
    setLast(kind);
    for (let i = 0; i < paths.length; i += PATHS_PER_COMMAND) {
      const value = await commands[kind].run({
        ...treeInput(id),
        paths: paths.slice(i, i + PATHS_PER_COMMAND),
      });
      if (!value) break;
    }
  }
  return { apply, busy, error };
}
