import { useMemo } from 'react';
import type { DiffFile, FileChange, SourceControlState } from '@/domain';
import { commitStage, type CommitFlowState, type CommitStage } from '../lib/commit-flow';
import { useChangesStore, type DiffNote, type LocalCommit } from '../store/changes-store';

export interface WorktreeChanges {
  staged: FileChange[];
  unstaged: FileChange[];
  diffs: Map<string, DiffFile>;
  commits: LocalCommit[];
  flow: CommitFlowState;
  stage: CommitStage;
  notes: DiffNote[];
}

/** The source-control fixture with this session's staging, commits and notes applied. */
export function useWorktreeChanges(
  state: SourceControlState | undefined,
  hasPullRequest: boolean,
): WorktreeChanges | undefined {
  const id = state?.worktreeId ?? '';
  const overrides = useChangesStore((s) => s.staged[id]);
  const removed = useChangesStore((s) => s.removed[id]);
  const localCommits = useChangesStore((s) => s.commits[id]);
  const storedFlow = useChangesStore((s) => s.flow[id]);
  const storedNotes = useChangesStore((s) => s.notes[id]);
  const deletedNotes = useChangesStore((s) => s.deletedNotes);

  return useMemo(() => {
    if (!state) return undefined;
    const hidden = new Set(removed ?? []);
    const changes = state.changes
      .filter((change) => !hidden.has(change.path))
      .map((change) => ({ ...change, staged: overrides?.[change.path] ?? change.staged }));
    const staged = changes.filter((change) => change.staged);
    const unstaged = changes.filter((change) => !change.staged);
    const flow = storedFlow ?? { ahead: state.ahead, pushed: false };
    const commits: LocalCommit[] = [...(localCommits ?? []), ...state.recentCommits];
    const seeded = (state.notes ?? [])
      .filter((note) => !deletedNotes.includes(note.id))
      .map((note): DiffNote => ({
        ...note,
        path: note.path ?? '',
        line: note.line ?? 0,
        side: 'new',
      }));
    return {
      staged,
      unstaged,
      diffs: new Map(state.diffs.map((diff) => [diff.path, diff])),
      commits,
      flow,
      stage: commitStage({
        stagedCount: staged.length,
        unstagedCount: unstaged.length,
        ahead: flow.ahead,
        pushed: flow.pushed,
        hasPullRequest: hasPullRequest || flow.createdPr !== undefined,
      }),
      notes: [...seeded, ...(storedNotes ?? [])],
    };
  }, [
    state,
    overrides,
    removed,
    localCommits,
    storedFlow,
    storedNotes,
    deletedNotes,
    hasPullRequest,
  ]);
}
