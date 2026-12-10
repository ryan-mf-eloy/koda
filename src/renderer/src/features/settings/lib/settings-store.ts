import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { PermissionMode } from '@/domain';

/** Settings that are not presentation preferences (those live in `usePreferences`). */
export interface SettingsValues {
  launchAtLogin: boolean;
  landingPage: 'last' | 'inbox' | 'chat' | 'tasks' | 'agents';
  confirmClose: boolean;
  permissionMode: PermissionMode;
  workspaceFolder: string;
  fontSize: number;
  chatWidth: 'narrow' | 'comfortable' | 'wide';
  dateFormat: 'auto' | 'dmy' | 'mdy' | 'ymd';
  timeFormat: '12h' | '24h';
  timezone: string;
  doNotDisturb: boolean;
  dndFrom: string;
  dndTo: string;
  badge: boolean;
  branchPrefix: string;
  authorName: string;
  authorEmail: string;
  signCommits: boolean;
  autoFetch: 'off' | '5m' | '15m' | '60m';
  worktreePath: string;
  draftPrs: boolean;
  coAuthor: boolean;
  storeLocally: boolean;
  /** Rebound shortcuts by id; an empty array means unassigned. */
  shortcutOverrides: Record<string, string[]>;
}

export const settingsDefaults: SettingsValues = {
  launchAtLogin: true,
  landingPage: 'last',
  confirmClose: true,
  permissionMode: 'ask',
  workspaceFolder: '~/Koda',
  fontSize: 13,
  chatWidth: 'comfortable',
  dateFormat: 'auto',
  timeFormat: '24h',
  timezone: 'auto',
  doNotDisturb: false,
  dndFrom: '22:00',
  dndTo: '08:00',
  badge: true,
  branchPrefix: 'koda/',
  authorName: 'Maya Costa',
  authorEmail: 'maya@acme.dev',
  signCommits: false,
  autoFetch: '15m',
  worktreePath: '~/Koda/worktrees',
  draftPrs: true,
  coAuthor: true,
  storeLocally: true,
  shortcutOverrides: {},
};

interface SettingsState extends SettingsValues {
  /** The row that changed last, for the "Saved" tick. */
  lastSaved?: { id: string; at: number };
  update: (rowId: string, patch: Partial<SettingsValues>) => void;
  markSaved: (rowId: string) => void;
  clearSaved: (at: number) => void;
  reset: () => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...settingsDefaults,
      update: (rowId, patch) => set({ ...patch, lastSaved: { id: rowId, at: Date.now() } }),
      markSaved: (rowId) => set({ lastSaved: { id: rowId, at: Date.now() } }),
      clearSaved: (at) => set((s) => (s.lastSaved?.at === at ? { lastSaved: undefined } : s)),
      reset: () => set({ ...settingsDefaults, lastSaved: undefined }),
    }),
    {
      name: 'koda.settings',
      partialize: ({
        lastSaved: _saved,
        update: _u,
        markSaved: _m,
        clearSaved: _c,
        reset: _r,
        ...values
      }) => values,
    },
  ),
);
