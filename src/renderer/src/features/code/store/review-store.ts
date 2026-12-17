import { create } from 'zustand';
export type MergeMethod = 'squash' | 'merge' | 'rebase';
export type ReviewAction = 'comment' | 'approve' | 'request-changes';
export const prKey = (repoId: string, number: number) => `${repoId}#${number}`;
interface ReviewState {
  mergeMethod: Record<string, MergeMethod>;
  setMergeMethod: (key: string, method: MergeMethod) => void;
}
export const useReviewStore = create<ReviewState>((set) => ({
  mergeMethod: {},
  setMergeMethod: (key, method) =>
    set((state) => ({ mergeMethod: { ...state.mergeMethod, [key]: method } })),
}));
