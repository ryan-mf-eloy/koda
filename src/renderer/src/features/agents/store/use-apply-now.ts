import type { ApplyToAgent } from '../artifacts/use-delete-artifacts';
import { useAgentsStore } from './agents-store';
import { useDraftStore } from './draft-context';

/**
 * In the editor: apply a change that takes effect at once (deleted files, cleared cache) to the
 * saved agent and the draft, and publish it so the rest of the app sees it.
 */
export function useApplyNow(): ApplyToAgent {
  const store = useDraftStore();
  const save = useAgentsStore((state) => state.save);
  return (recipe) => {
    store.getState().apply(recipe);
    save(store.getState().original);
  };
}
