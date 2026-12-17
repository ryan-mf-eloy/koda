import { Navigate, useParams } from 'react-router';
import { Page, Skeleton } from '@/design-system/primitives';
import { useRepo } from '../hooks/use-repo';
import { CodeFrame } from './CodeFrame';

/** `/code/:repoId` → the primary (or last opened) worktree's changes. */
export function CodeIndexRedirect() {
  const { repoId = '' } = useParams();
  const { status, repo, worktree, unavailable } = useRepo(repoId);
  if (status === 'ready' && repo && worktree) {
    return <Navigate replace to={`/code/${repo.id}/changes/${worktree.id}`} />;
  }
  if (status !== 'loading' || unavailable)
    return (
      <CodeFrame repoId={repoId} tab="changes">
        {null}
      </CodeFrame>
    );
  return (
    <Page>
      <Skeleton className="m-6 h-6 w-48" />
    </Page>
  );
}
