import { useEffect, useMemo } from 'react';
import type { RepoView, RepoDetails, WorktreeView } from '@koda/contracts/entities/code';
import type { PullRequestView } from '@koda/contracts/entities/forge';
import type { Repo } from '@/domain';
import { resolveRepoProfile } from '@/domain/git-profiles';
import { readQuery } from './data/read';
import { usePagedQuery, useQuery } from './data/hooks';
import { coreEntityId, legacyEntityId } from './legacy/fixture-ids';

export type {
  RepoView,
  RepoDetails,
  WorktreeView,
  SourceControlView,
  DiffNoteView,
  TrustPreview,
  ForgeStatus,
} from '@koda/contracts/entities/code';
export type {
  PullRequestView,
  IssueView,
  ReviewCommentView,
  PipelineView,
} from '@koda/contracts/entities/forge';
import type { TerminalView as TerminalRecord } from '@koda/contracts/entities/terminals';
export type TerminalView = TerminalRecord & { generation?: number };
export type { TerminalEvent, TerminalSize } from '@koda/contracts/entities/terminals';

/** URL aliases are a web presentation detail. Only contract ids cross the transport. */
export const projectInput = (repoId: string) => ({ repoId: coreEntityId('rep', repoId) });
export const treeInput = (worktreeId: string) => ({ worktreeId: coreEntityId('wtr', worktreeId) });
export const pullInput = (repoId: string, number: number) => ({ ...projectInput(repoId), number });

function treeView(row: WorktreeView) {
  return { ...row, id: legacyEntityId(row.id), repoId: legacyEntityId(row.repoId) };
}

export type Checkout = Omit<WorktreeView, 'id' | 'repoId'> & { id: string; repoId: string };
export type Project<T extends RepoView = RepoView> = Omit<T, 'id' | 'worktrees'> & {
  id: string;
  worktrees: Checkout[];
};

function projectView<T extends RepoView>(row: T): Project<T> {
  return { ...row, id: legacyEntityId(row.id), worktrees: row.worktrees.map(treeView) };
}

export function useProject(repoId: string, preview = false) {
  const query = useQuery(
    'code.getRepo',
    { ...projectInput(repoId), ...(preview ? { preview: true } : {}) },
    { enabled: !!repoId },
  );
  const data = useMemo(
    () =>
      query.status === 'ready' && query.data ? projectView<RepoDetails>(query.data) : undefined,
    [query.data, query.status],
  );
  return { ...query, data };
}

/** Project registration is bounded at 200. Load both pages for the sidebar and commands. */
export function useProjects() {
  const query = usePagedQuery('code.listRepos', { limit: 100 });
  const { status, hasMore, refetching, error, fetchNext, items } = query;
  useEffect(() => {
    if (status === 'ready' && hasMore && !refetching && !error) void fetchNext();
  }, [status, hasMore, refetching, error, fetchNext, items]);
  const data = useMemo(
    () => (status === 'ready' ? items.map(projectView) : undefined),
    [status, items],
  );
  return { ...query, data };
}

export function useGitProfiles() {
  const query = useQuery('code.listGitProfiles', {});
  const data = query.status === 'ready' ? query.data : undefined;
  const usage: Record<string, number> = data?.usage ?? {};
  return { ...query, profiles: data?.profiles ?? [], usage };
}

export function useRepoGitProfile(repo: Pick<Repo, 'gitProfileId' | 'host'> | undefined) {
  const { profiles, status, refetch } = useGitProfiles();
  return {
    ...resolveRepoProfile(profiles, repo?.gitProfileId ?? null, repo?.host),
    empty: profiles.length === 0,
    status,
    refetch,
  };
}

/** Keep draft requests distinct, even when a host also includes them in the open feed. */
export function useOpenPulls(repoId: string) {
  const input = projectInput(repoId);
  const open = usePagedQuery('code.listPulls', { ...input, state: 'open' });
  const draft = usePagedQuery('code.listPulls', { ...input, state: 'draft' });
  const items = useMemo(
    () =>
      Array.from(new Map([...open.items, ...draft.items].map((row) => [row.number, row])).values()),
    [open.items, draft.items],
  );
  return { open, draft, items };
}

export type { JobLogChunk, ExplanationEvent } from '@koda/contracts/entities/forge';
export type { TerminalSnapshot } from '@koda/contracts/entities/terminals';

export function usePipelines(repoId: string) {
  return usePagedQuery('code.listPipelines', projectInput(repoId));
}
export function usePipeline(repoId: string, pipelineId: string) {
  return useQuery('code.getPipeline', { ...projectInput(repoId), pipelineId });
}
export function pipelineHref(repoId: string, id: string) {
  return `/code/${legacyEntityId(repoId)}/pipelines/${encodeURIComponent(id)}`;
}

export async function loadProjects() {
  const projects: Project[] = [];
  let page = await readQuery('code.listRepos', { limit: 100 });
  for (;;) {
    projects.push(...page.items.map(projectView));
    if (!page.nextCursor || projects.length >= 200) return projects;
    page = await readQuery('code.listRepos', { limit: 100, cursor: page.nextCursor });
  }
}

/** The home screen is a summary. Page through the complete lists in the project. */
export async function loadProjectActivity(
  projects: Project[],
  current?: { repo: { id: string }; worktree: { id: string } },
) {
  const pulls = new Map<string, PullRequestView>();
  let partial = false;
  for (let index = 0; index < projects.length; index += 4) {
    const requests = projects
      .slice(index, index + 4)
      .flatMap((repo) =>
        (['open', 'draft'] as const).map((state) =>
          readQuery('code.listPulls', { ...projectInput(repo.id), state }),
        ),
      );
    for (const result of await Promise.allSettled(requests)) {
      if (result.status === 'rejected') {
        partial = true;
        continue;
      }
      if (result.value.nextCursor) partial = true;
      for (const pr of result.value.items) pulls.set(pr.repoId + '#' + pr.number, pr);
    }
  }
  const ready =
    current &&
    projects
      .find((r) => r.id === current.repo.id)
      ?.worktrees.find((w) => w.id === current.worktree.id)?.state === 'ready';
  const sourceControl = ready
    ? await readQuery('code.sourceControl', treeInput(current.worktree.id)).catch(() => undefined)
    : undefined;
  const runs = current
    ? await readQuery('code.listPipelines', projectInput(current.repo.id)).catch(() => undefined)
    : undefined;
  return {
    pulls: [...pulls.values()].map((pr) => ({ ...pr, repoId: legacyEntityId(pr.repoId) })),
    sourceControl,
    pipelines: (runs?.items ?? []).map((row) => ({ ...row, repoId: legacyEntityId(row.repoId) })),
    partialActivity:
      partial ||
      !!runs?.nextCursor ||
      (!!current && (!runs || !sourceControl || sourceControl.truncated)),
  };
}
