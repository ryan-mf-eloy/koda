import type { ApplyToAgent } from '../artifacts/use-delete-artifacts';
import { applyAgentEdit } from './agent-writes';
import { useDraftStore } from './draft-context';

/**
 * In the editor: apply a change that takes effect at once (deleted files, cleared cache) to the
 * saved agent and the draft, and save it so the rest of the app sees it.
 */
export function useApplyNow(): ApplyToAgent {
  const store = useDraftStore();
  return (recipe) => {
    const before = store.getState().original;
    store.getState().apply(recipe);
    const after = store.getState().original;
    void applyAgentEdit(before, after).then(
      (saved) => {
        if (saved) store.getState().apply((agent) => ({ ...agent, rev: saved.rev }));
      },
      () => undefined,
    );
  };
}
