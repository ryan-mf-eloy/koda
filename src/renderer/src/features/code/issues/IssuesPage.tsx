import { CircleDot } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router';
import type { Issue } from '@/domain';
import { Mascot } from '@/design-system/mascots';
import { EmptyState, PageBody, PageToolbar, SearchInput, Tabs } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useRepo } from '../hooks/use-repo';
import { useReviewStore } from '../store/review-store';
import { CodeFrame } from '../shared/CodeFrame';
import { ListSkeleton } from '../shared/ListSkeleton';
import { RepoPanel } from '../shared/RepoPanel';
import { IssueDrawer } from './IssueDrawer';
import { IssueRow } from './IssueRow';

type Filter = Issue['state'];

/** `/code/:repoId/issues` — issues from GitHub, GitLab, Linear and Jira; `?issue=n` opens one. */
export function IssuesPage() {
  const { repoId = '' } = useParams();
  const { t } = useTranslation('code');
  usePageTab({ title: t('tabs.issues'), icon: <CircleDot strokeWidth={1.75} /> });
  const { repo } = useRepo(repoId);
  const issues = useResource(() => services.code.issues(repoId), [repoId]);
  const assigned = useReviewStore((s) => s.assigned);
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');
  const [lastOpened, setLastOpened] = useState<number>();

  const openNumber = params.get('issue') ? Number(params.get('issue')) : undefined;
  const shownNumber = openNumber ?? lastOpened;
  const all = issues.data ?? [];
  const needle = query.trim().toLowerCase();
  const shown = all
    .filter((issue) => issue.state === filter)
    .filter(
      (issue) =>
        !needle ||
        `${issue.title} #${issue.number} ${issue.labels.map((l) => l.name).join(' ')}`
          .toLowerCase()
          .includes(needle),
    );

  const open = (number: number) => {
    setLastOpened(number);
    setParams({ issue: String(number) }, { replace: true });
  };

  return (
    <CodeFrame repoId={repoId} tab="issues">
      <PageToolbar>
        <Tabs
          variant="pill"
          size="sm"
          label={t('issues.filter')}
          value={filter}
          onValueChange={(value) => setFilter(value as Filter)}
          items={(['open', 'closed'] as const).map((value) => ({
            value,
            label: t(`issues.stateValue.${value}`),
            count: all.filter((issue) => issue.state === value).length,
          }))}
        />
        <span className="flex-1" />
        <SearchInput
          size="sm"
          value={query}
          onValueChange={setQuery}
          placeholder={t('issues.search')}
          aria-label={t('issues.search')}
          containerClassName="w-60"
        />
      </PageToolbar>
      <PageBody padded={false}>
        {issues.status !== 'ready' ? (
          <ListSkeleton />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={
              <Mascot
                spec={{ seed: 'no-issues', shape: 'star', hue: 'honey', accessory: 'none' }}
                mood="sleeping"
                size="xl"
              />
            }
            title={t('issues.empty')}
            description={t('issues.emptyHint')}
          />
        ) : (
          <div className="flex flex-col">
            {shown.map((issue) => (
              <IssueRow
                key={issue.number}
                issue={issue}
                assigneeId={assigned[`${issue.repoId}#${issue.number}`] ?? issue.assigneeAgentId}
                selected={issue.number === openNumber}
                onOpen={() => open(issue.number)}
              />
            ))}
          </div>
        )}
      </PageBody>
      <IssueDrawer
        open={openNumber !== undefined}
        issue={all.find((issue) => issue.number === shownNumber)}
        onClose={() => setParams({}, { replace: true })}
      />
      {repo ? (
        <RightPanelContent>
          <RepoPanel repo={repo} />
        </RightPanelContent>
      ) : null}
    </CodeFrame>
  );
}
