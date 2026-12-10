import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Command } from '@/shared/feature';
import { useLayout } from '@/shared/layout';

/** A feature command plus the i18n namespace its title lives in. */
export type RegisteredCommand = Command & { namespace: string };

/** Paths remembered; the empty view shows the first few that still resolve. */
export const MAX_RECENTS = 12;

/** `new-tab` opens the picked result in a new workspace tab (the title bar's "+" uses it). */
export type SearchMode = 'navigate' | 'new-tab';

interface SearchState {
  mode: SearchMode;
  setMode: (mode: SearchMode) => void;
  /** Commands contributed by every feature's manifest. */
  commands: RegisteredCommand[];
  /** Most recent first; paths the user went to. */
  recents: string[];
  registerCommands: (commands: RegisteredCommand[]) => void;
  addRecent: (path: string) => void;
  clearRecents: () => void;
}

/** Adds a path to the front of the recents list, de-duplicated and capped. */
export function pushRecent(recents: string[], path: string, max = MAX_RECENTS): string[] {
  return [path, ...recents.filter((entry) => entry !== path)].slice(0, max);
}

export const useSearchStore = create<SearchState>()(
  persist(
    (set) => ({
      mode: 'navigate',
      setMode: (mode) => set({ mode }),
      commands: [],
      recents: [],
      registerCommands: (commands) => set({ commands }),
      addRecent: (path) => set((state) => ({ recents: pushRecent(state.recents, path) })),
      clearRecents: () => set({ recents: [] }),
    }),
    { name: 'koda.search', partialize: ({ recents }) => ({ recents }) },
  ),
);

/**
 * Hands the app's feature commands to quick search. Call once at startup with `commands` from
 * `app/registry.ts` (features cannot import from `app/`).
 */
export function registerCommands(commands: RegisteredCommand[]): void {
  useSearchStore.getState().registerCommands(commands);
}

/** Opens quick search; `new-tab` makes Enter open the result in a new tab. */
export function openQuickSearch(mode: SearchMode = 'navigate'): void {
  useSearchStore.getState().setMode(mode);
  useLayout.getState().setSearchOpen(true);
}
