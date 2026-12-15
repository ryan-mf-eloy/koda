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
import { services, useResource } from '@/services';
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
  const { status, repo, worktree, unavailable } = useRepo(repoId, worktreeId);
  const hosts = useResource(() => services.code.hosts(), []);

  if (unavailable) {
    return (
      <Page>
        <PageHeader icon={<FolderGit2 strokeWidth={1.75} />} title={t('title')} />
        <ComingSoon fill />
      </Page>
    );
  }

  if (status === 'ready' && !repo) {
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
          action={
            <Button onClick={() => navigate('/code/acme-web')}>{t('notFound.action')}</Button>
          }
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
          repo && worktree ? (
            <>
              {actions}
              <GitProfileButton repo={repo} />
              <span className="hidden @3xl/code:flex">
                <HostChip
                  host={repo.host}
                  machine={hosts.data?.find((h) => h.id === repo.hostId)}
                />
              </span>
              <WorktreeSwitcher repo={repo} current={worktree} />
            </>
          ) : null
        }
        tabs={<CodeTabs repoId={repoId} worktreeId={worktree?.id} value={tab} />}
      />
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </Page>
  );
}
