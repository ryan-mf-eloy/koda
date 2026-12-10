import { create } from 'zustand';
import type { PullRequest, ReviewComment } from '@/domain';
import { reduceCommitFlow, type CommitFlowState } from '../lib/commit-flow';

export type DiffMode = 'unified' | 'split';
export type FileView = 'list' | 'tree';

/** A review note left on a diff line, by the user or an agent. */
export interface DiffNote extends ReviewComment {
  path: string;
  line: number;
  side: 'old' | 'new';
  sentToAgent?: boolean;
}

export interface LocalCommit {
  sha: string;
  message: string;
  author: string;
  at: string;
}

interface ChangesState {
  diffMode: DiffMode;
  wrap: boolean;
  fileView: FileView;
  setDiffMode: (mode: DiffMode) => void;
  toggleWrap: () => void;
  setFileView: (view: FileView) => void;

  /** Last worktree opened per repo, so other tabs keep the switcher in sync. */
  activeWorktree: Record<string, string>;
  setActiveWorktree: (repoId: string, worktreeId: string) => void;

  /** Staging overrides per worktree: path → staged. */
  staged: Record<string, Record<string, boolean>>;
  /** Paths discarded or committed per worktree (hidden from the file list). */
  removed: Record<string, string[]>;
  commits: Record<string, LocalCommit[]>;
  flow: Record<string, CommitFlowState>;
  messages: Record<string, string>;
  setStaged: (worktreeId: string, paths: string[], staged: boolean) => void;
  discard: (worktreeId: string, path: string) => void;
  setMessage: (worktreeId: string, message: string) => void;
  commit: (worktreeId: string, paths: string[], initial: CommitFlowState, author: string) => void;
  push: (worktreeId: string, initial: CommitFlowState) => void;
  /** Pull requests opened from the Changes flow this session, per repo. */
  openedPulls: Record<string, PullRequest[]>;
  createPr: (worktreeId: string, initial: CommitFlowState, pull: PullRequest) => void;

  /** Notes per scope: a worktree id, or `pr:<repo>#<number>`. */
  notes: Record<string, DiffNote[]>;
  /** Seeded notes the user deleted. */
  deletedNotes: string[];
  addNote: (scope: string, note: DiffNote) => void;
  deleteNote: (scope: string, id: string) => void;
  sendNote: (scope: string, id: string) => void;
}

let shaCounter = 0x3e1;

/** A believable short sha for simulated commits. */
function nextSha(): string {
  shaCounter = (shaCounter * 2654435761 + 0x9e37) % 0xfffffff;
  return shaCounter.toString(16).padStart(7, '0').slice(0, 7);
}

export const useChangesStore = create<ChangesState>((set) => ({
  diffMode: 'unified',
  wrap: false,
  fileView: 'list',
  setDiffMode: (diffMode) => set({ diffMode }),
  toggleWrap: () => set((state) => ({ wrap: !state.wrap })),
  setFileView: (fileView) => set({ fileView }),

  activeWorktree: {},
  setActiveWorktree: (repoId, worktreeId) =>
    set((state) =>
      state.activeWorktree[repoId] === worktreeId
        ? state
        : { activeWorktree: { ...state.activeWorktree, [repoId]: worktreeId } },
    ),

  staged: {},
  removed: {},
  commits: {},
  flow: {},
  messages: {},
  setStaged: (worktreeId, paths, staged) =>
    set((state) => {
      const next = { ...state.staged[worktreeId] };
      for (const path of paths) next[path] = staged;
      return { staged: { ...state.staged, [worktreeId]: next } };
    }),
  discard: (worktreeId, path) =>
    set((state) => ({
      removed: { ...state.removed, [worktreeId]: [...(state.removed[worktreeId] ?? []), path] },
    })),
  setMessage: (worktreeId, message) =>
    set((state) => ({ messages: { ...state.messages, [worktreeId]: message } })),
  commit: (worktreeId, paths, initial, author) =>
    set((state) => {
      const message = state.messages[worktreeId]?.trim() || 'Update files';
      const commit: LocalCommit = {
        sha: nextSha(),
        message: message.split('\n')[0]!,
        author,
        at: new Date().toISOString(),
      };
      return {
        removed: {
          ...state.removed,
          [worktreeId]: [...(state.removed[worktreeId] ?? []), ...paths],
        },
        commits: { ...state.commits, [worktreeId]: [commit, ...(state.commits[worktreeId] ?? [])] },
        flow: {
          ...state.flow,
          [worktreeId]: reduceCommitFlow(state.flow[worktreeId] ?? initial, { type: 'commit' }),
        },
        messages: { ...state.messages, [worktreeId]: '' },
      };
    }),
  push: (worktreeId, initial) =>
    set((state) => ({
      flow: {
        ...state.flow,
        [worktreeId]: reduceCommitFlow(state.flow[worktreeId] ?? initial, { type: 'push' }),
      },
    })),
  openedPulls: {},
  createPr: (worktreeId, initial, pull) =>
    set((state) => ({
      flow: {
        ...state.flow,
        [worktreeId]: reduceCommitFlow(state.flow[worktreeId] ?? initial, {
          type: 'create-pr',
          number: pull.number,
        }),
      },
      openedPulls: {
        ...state.openedPulls,
        [pull.repoId]: [...(state.openedPulls[pull.repoId] ?? []), pull],
      },
    })),

  notes: {},
  deletedNotes: [],
  addNote: (scope, note) =>
    set((state) => ({ notes: { ...state.notes, [scope]: [...(state.notes[scope] ?? []), note] } })),
  deleteNote: (scope, id) =>
    set((state) => ({
      notes: { ...state.notes, [scope]: (state.notes[scope] ?? []).filter((n) => n.id !== id) },
      deletedNotes: [...state.deletedNotes, id],
    })),
  sendNote: (scope, id) =>
    set((state) => ({
      notes: {
        ...state.notes,
        [scope]: (state.notes[scope] ?? []).map((n) =>
          n.id === id ? { ...n, sentToAgent: true } : n,
        ),
      },
    })),
}));
