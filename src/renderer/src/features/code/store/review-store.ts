import { create } from 'zustand';
import type { Check, ReviewComment } from '@/domain';

export type MergeMethod = 'squash' | 'merge' | 'rebase';
export type ReviewAction = 'comment' | 'approve' | 'request-changes';

/** Key of a pull request inside the store. */
export const prKey = (repoId: string, number: number) => `${repoId}#${number}`;

interface ReviewState {
  merged: Record<string, { method: MergeMethod; at: string }>;
  mergeMethod: Record<string, MergeMethod>;
  mergeWhenReady: Record<string, boolean>;
  setMergeMethod: (key: string, method: MergeMethod) => void;
  toggleMergeWhenReady: (key: string) => void;
  merge: (key: string) => void;

  /** Comment id → resolved, overriding the fixture. */
  resolved: Record<string, boolean>;
  toggleResolved: (commentId: string, current: boolean) => void;
  /** New timeline entries per PR, and new replies per thread. */
  comments: Record<string, ReviewComment[]>;
  replies: Record<string, ReviewComment[]>;
  addComment: (key: string, comment: ReviewComment) => void;
  addReply: (threadId: string, reply: ReviewComment) => void;
  /** The current user's submitted review per PR. */
  reviews: Record<string, ReviewAction>;
  submitReview: (key: string, action: ReviewAction, comment?: ReviewComment) => void;
  /** Reviewers asked for in this session (e.g. "Ask Juno to review"). */
  requested: Record<string, string[]>;
  requestReview: (key: string, name: string) => void;

  /** Check / job status overrides: `<scope>:<id>` → status. */
  statuses: Record<string, Check['status']>;
  /** Simulates a re-run: running now, passing a little later. */
  rerun: (ids: string[]) => void;
  cancel: (ids: string[]) => void;

  /** Issues assigned in this session: `<repo>#<number>` → agent id. */
  assigned: Record<string, string>;
  assign: (key: string, agentId: string) => void;
}

const RERUN_MS = 3200;

export const useReviewStore = create<ReviewState>((set) => ({
  merged: {},
  mergeMethod: {},
  mergeWhenReady: {},
  setMergeMethod: (key, method) =>
    set((state) => ({ mergeMethod: { ...state.mergeMethod, [key]: method } })),
  toggleMergeWhenReady: (key) =>
    set((state) => ({
      mergeWhenReady: { ...state.mergeWhenReady, [key]: !state.mergeWhenReady[key] },
    })),
  merge: (key) =>
    set((state) => ({
      merged: {
        ...state.merged,
        [key]: { method: state.mergeMethod[key] ?? 'squash', at: new Date().toISOString() },
      },
    })),

  resolved: {},
  toggleResolved: (commentId, current) =>
    set((state) => ({ resolved: { ...state.resolved, [commentId]: !current } })),
  comments: {},
  replies: {},
  addComment: (key, comment) =>
    set((state) => ({
      comments: { ...state.comments, [key]: [...(state.comments[key] ?? []), comment] },
    })),
  addReply: (threadId, reply) =>
    set((state) => ({
      replies: { ...state.replies, [threadId]: [...(state.replies[threadId] ?? []), reply] },
    })),
  reviews: {},
  submitReview: (key, action, comment) =>
    set((state) => ({
      reviews: { ...state.reviews, [key]: action },
      comments: comment
        ? { ...state.comments, [key]: [...(state.comments[key] ?? []), comment] }
        : state.comments,
    })),
  requested: {},
  requestReview: (key, name) =>
    set((state) => ({
      requested: {
        ...state.requested,
        [key]: [...new Set([...(state.requested[key] ?? []), name])],
      },
    })),

  statuses: {},
  rerun: (ids) => {
    set((state) => ({
      statuses: { ...state.statuses, ...Object.fromEntries(ids.map((id) => [id, 'running'])) },
    }));
    setTimeout(() => {
      set((state) => ({
        statuses: { ...state.statuses, ...Object.fromEntries(ids.map((id) => [id, 'success'])) },
      }));
    }, RERUN_MS);
  },
  cancel: (ids) =>
    set((state) => ({
      statuses: { ...state.statuses, ...Object.fromEntries(ids.map((id) => [id, 'cancelled'])) },
    })),

  assigned: {},
  assign: (key, agentId) => set((state) => ({ assigned: { ...state.assigned, [key]: agentId } })),
}));
