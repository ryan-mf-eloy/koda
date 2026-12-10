import { GitPullRequest } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { PullRequest } from '@/domain';
import { Mascot } from '@/design-system/mascots';
import { EmptyState, PageBody, PageToolbar, SearchInput, Tabs } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useRepo } from '../../hooks/use-repo';
import { prKey, useReviewStore } from '../../store/review-store';
import { CodeFrame } from '../shared/CodeFrame';
import { ListSkeleton } from '../shared/ListSkeleton';
import { RepoPanel } from '../shared/RepoPanel';
import { PullRow } from './PullRow';

type Filter = PullRequest['state'];
const FILTERS: Filter[] = ['open', 'draft', 'merged', 'closed'];

/** `/code/:repoId/pulls` — filterable list of pull requests. */
export function PullsPage() {
  const { repoId = '' } = useParams();
  const { t } = useTranslation('code');
  usePageTab({ title: t('tabs.pulls'), icon: <GitPullRequest strokeWidth={1.75} /> });
  const { repo } = useRepo(repoId);
  const pulls = useResource(() => services.code.pullRequests(repoId), [repoId]);
  const merged = useReviewStore((s) => s.merged);
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');

  const stateOf = (pr: PullRequest): Filter =>
    merged[prKey(pr.repoId, pr.number)] ? 'merged' : pr.state;
  const all = pulls.data ?? [];
  const needle = query.trim().toLowerCase();
  const shown = all
    .filter((pr) => stateOf(pr) === filter)
    .filter(
      (pr) =>
        !needle || `${pr.title} #${pr.number} ${pr.sourceBranch}`.toLowerCase().includes(needle),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return (
    <CodeFrame repoId={repoId} tab="pulls">
      <PageToolbar>
        <Tabs
          variant="pill"
          size="sm"
          label={t('pulls.filter')}
          value={filter}
          onValueChange={(value) => setFilter(value as Filter)}
          items={FILTERS.map((value) => ({
            value,
            label: t(`pullState.${value}`),
            count: all.filter((pr) => stateOf(pr) === value).length,
          }))}
        />
        <span className="flex-1" />
        <SearchInput
          size="sm"
          value={query}
          onValueChange={setQuery}
          placeholder={t('pulls.search')}
          aria-label={t('pulls.search')}
          containerClassName="w-60"
        />
      </PageToolbar>
      <PageBody padded={false}>
        {pulls.status !== 'ready' ? (
          <ListSkeleton />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={
              <Mascot
                spec={{ seed: 'no-prs', shape: 'pill', hue: 155, eyes: 'oval' }}
                mood="sleeping"
                size="xl"
              />
            }
            title={t('pulls.empty', { state: t(`pullState.${filter}`).toLowerCase() })}
            description={t('pulls.emptyHint')}
          />
        ) : (
          <div className="flex flex-col">
            {shown.map((pr) => (
              <PullRow key={pr.number} pr={pr} />
            ))}
          </div>
        )}
      </PageBody>
      {repo ? (
        <RightPanelContent>
          <RepoPanel repo={repo} />
        </RightPanelContent>
      ) : null}
    </CodeFrame>
  );
}
