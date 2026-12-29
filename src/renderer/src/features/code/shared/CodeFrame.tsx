import { FolderGit2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Mascot } from '@/design-system/mascots';
import {
  Button,
  ComingSoon,
  EmptyState,
  Page,
  PageHeader,
  Skeleton,
} from '@/design-system/primitives';
import { useQuery } from '@/services';
import { ProjectControls, ForgeNotice } from '../projects/ProjectControls';
import { CodeQueryState } from './CodeQueryState';
import { useRepo } from '../hooks/use-repo';
import { CodeTabs, type CodeTab } from './CodeTabs';
import { GitProfileButton } from './GitProfileButton';
import { HostChip } from './HostChip';
import { WorktreeSwitcher } from './WorktreeSwitcher';

export interface CodeFrameProps {
  repoId: string;
  tab: CodeTab;
  worktreeId?: string;
  /** Extra buttons in the header, before the Git profile and the host chip. */
  actions?: ReactNode;
  children: ReactNode;
}

/** The project header every Code route shares: repo, Git profile, host, worktree switcher and tabs. */
export function CodeFrame({ repoId, tab, worktreeId, actions, children }: CodeFrameProps) {
  const { t } = useTranslation('code');
  const navigate = useNavigate();
  const query = useRepo(repoId, worktreeId);
  const { status, repo, worktree, unavailable } = query;
  const hosts = useQuery('code.listHosts', {});

  if (unavailable) {
    return (
      <Page>
        <PageHeader icon={<FolderGit2 strokeWidth={1.75} />} title={t('title')} />
        <ComingSoon fill />
      </Page>
    );
  }

  const missing =
    query.error?.code === 'code.repo_not_found' || query.error?.code === 'rpc.invalid_input';
  if (status === 'error' && !missing && !repo)
    return (
      <Page>
        <CodeQueryState query={query} />
      </Page>
    );
  if (status !== 'loading' && (!repo || missing)) {
    return (
      <Page>
        <EmptyState
          className="h-full"
          icon={
            <Mascot
              spec={{ seed: 'lost', shape: 'bean', hue: 'sky', accessory: 'none' }}
              mood="idle"
              size="xl"
            />
          }
          title={t('notFound.title')}
          description={t('notFound.description')}
          action={<Button onClick={() => navigate('/code')}>{t('notFound.action')}</Button>}
        />
      </Page>
    );
  }

  return (
    <Page className="@container/code">
      <PageHeader
        icon={<FolderGit2 strokeWidth={1.75} />}
        title={
          repo ? (
            <span>
              <span className="text-fg-muted">{repo.owner}/</span>
              {repo.name}
            </span>
          ) : (
            <Skeleton className="h-4 w-28" />
          )
        }
        actions={
          repo ? (
            <>
              {actions}
              <ProjectControls key={repo.id} repo={repo} />
              <GitProfileButton repo={repo} />
              <span className="hidden @3xl/code:flex">
                <HostChip
                  host={repo.host}
                  machine={hosts.data?.find((h) => h.id === repo.hostId)}
                />
              </span>
              {worktree && <WorktreeSwitcher repo={repo} current={worktree} />}
            </>
          ) : null
        }
        tabs={repo ? <CodeTabs repoId={repoId} worktreeId={worktree?.id} value={tab} /> : undefined}
      />
      {repo && <ForgeNotice repo={repo} />}
      {status === 'error' && <CodeQueryState query={query} />}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </Page>
  );
}
