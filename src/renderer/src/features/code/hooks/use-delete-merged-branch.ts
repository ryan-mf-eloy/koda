import type { QueryResult } from '@/services';
export interface DeleteMergedBranch {
  run: (input: {
    repoId: string;
    number: number;
    expectedSourceBranch: string;
    expectedHeadSha: string;
    acceptNonAtomicHead: true;
  }) => Promise<{ ok: true } | undefined>;
  state: string;
  error: QueryResult<unknown>['error'];
}

/** Older peers do not expose branch deletion separately from merge. */
export function useDeleteMergedBranch(): DeleteMergedBranch | undefined {
  return undefined;
}
