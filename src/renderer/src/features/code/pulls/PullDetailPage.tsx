import { GitPullRequest } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import type { PullRequest } from '@/domain';
import { Mascot } from '@/design-system/mascots';
import { EmptyState, Skeleton, Tabs } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useEffectivePull } from '../hooks/use-effective-pull';
import { pullWorktree } from '../lib/worktree-pull';
import { CodeFrame } from '../shared/CodeFrame';
import { ListSkeleton } from '../shared/ListSkeleton';
import { useChangesStore } from '../store/changes-store';
import { PullDetail } from './PullDetail';
import { PullSidebar } from './PullSidebar';

/** `/code/:repoId/pulls/:number` */
export function PullDetailPage() {
  const { repoId = '', number = '' } = useParams();
  const { t } = useTranslation('code');
  const fixture = useResource(
    () => services.code.pullRequest(repoId, Number(number)),
    [repoId, number],
  );
  // Pull requests opened from the Changes flow this session only live in the store.
  const opened = useChangesStore((s) =>
    s.openedPulls[repoId]?.find((item) => item.number === Number(number)),
  );
  const pr = { status: fixture.status, data: fixture.data ?? opened };
  const repo = useResource(() => services.code.repo(repoId), [repoId]);
  // Show the PR's own worktree in the switcher when one is checked out locally.
  const prWorktree = pullWorktree(repo.data?.worktrees, pr.data);
  usePageTab({
    title: pr.data ? `#${pr.data.number} ${pr.data.title}` : t('tabs.pulls'),
    icon: <GitPullRequest strokeWidth={1.75} />,
  });

  return (
    <CodeFrame repoId={repoId} tab="pulls" worktreeId={prWorktree?.id}>
      {pr.status !== 'ready' ? (
        <div className="flex flex-col gap-3 p-6">
          <Skeleton className="h-6 w-96" />
          <Skeleton className="h-4 w-72" />
          <ListSkeleton rows={4} />
        </div>
      ) : pr.data ? (
        <Loaded pr={pr.data} />
      ) : (
        <EmptyState
          className="h-full"
          icon={
            <Mascot
              spec={{ seed: 'no-pr', shape: 'bean', hue: 'orchid', accessory: 'none' }}
              size="xl"
            />
          }
          title={t('pulls.notFound', { number })}
          description={t('pulls.notFoundHint')}
        />
      )}
    </CodeFrame>
  );
}

function Loaded({ pr: fixture }: { pr: PullRequest }) {
  const pr = useEffectivePull(fixture);
  const user = useResource(() => services.session.user(), []);
  const [params, setParams] = useSearchParams();
  const { t } = useTranslation('code');
  const tab = params.get('tab') ?? 'conversation';
  const threads =
    pr.comments.length + pr.comments.reduce((n, c) => n + (c.replies?.length ?? 0), 0);
  return (
    <>
      <PullDetail
        pr={pr}
        tab={tab}
        userName={user.data?.name ?? ''}
        tabs={
          <Tabs
            label={t('pulls.sections')}
            value={tab}
            onValueChange={(value) =>
              setParams(value === 'conversation' ? {} : { tab: value }, { replace: true })
            }
            items={[
              { value: 'conversation', label: t('pulls.tab.conversation'), count: threads },
              { value: 'files', label: t('pulls.tab.files'), count: pr.files.length },
              { value: 'checks', label: t('pulls.tab.checks'), count: pr.checks.length },
            ]}
          />
        }
      />
      <RightPanelContent>
        <PullSidebar pr={pr} />
      </RightPanelContent>
    </>
  );
}
