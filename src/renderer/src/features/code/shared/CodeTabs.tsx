import { CircleDot, FileDiff, GitPullRequest, SquareTerminal, CirclePlay } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Tabs } from '@/design-system/primitives';
import { usePagedQuery } from '@/services';
import { projectInput, usePipelines } from '@/services/code';
import { usePullRequests } from '../hooks/use-pull-requests';
import { prKey, useReviewStore } from '../store/review-store';
import { CheckGlyph } from './CheckGlyph';

export type CodeTab = 'changes' | 'pulls' | 'issues' | 'pipelines' | 'terminal';

export interface CodeTabsProps {
  repoId: string;
  worktreeId?: string;
  value: CodeTab;
}

/** Changes · Pull requests (n) · Issues (n) · Pipelines (CI glyph) · Terminal. */
export function CodeTabs({ repoId, worktreeId, value }: CodeTabsProps) {
  const { t } = useTranslation('code');
  const navigate = useNavigate();
  const pulls = usePullRequests(repoId);
  const merged = useReviewStore((s) => s.merged);
  const issues = usePagedQuery('code.listIssues', { ...projectInput(repoId), state: 'open' });
  const pipelines = usePipelines(repoId);

  const openPulls = pulls.data?.filter(
    (pr) => !merged[prKey(pr.repoId, pr.number)] && (pr.state === 'open' || pr.state === 'draft'),
  ).length;
  const openIssues = issues.status === 'ready' ? issues.items.length : undefined;
  const latest = pipelines.items[0];

  const paths: Record<CodeTab, string> = {
    changes: worktreeId ? `/code/${repoId}/changes/${worktreeId}` : `/code/${repoId}`,
    pulls: `/code/${repoId}/pulls`,
    issues: `/code/${repoId}/issues`,
    pipelines: `/code/${repoId}/pipelines`,
    terminal: `/code/${repoId}/terminal`,
  };

  return (
    <Tabs
      label={t('tabs.label')}
      value={value}
      onValueChange={(next) => navigate(paths[next as CodeTab])}
      items={[
        { value: 'changes', label: t('tabs.changes'), icon: <FileDiff strokeWidth={1.75} /> },
        {
          value: 'pulls',
          label: t('tabs.pulls'),
          icon: <GitPullRequest strokeWidth={1.75} />,
          count: openPulls,
        },
        {
          value: 'issues',
          label: t('tabs.issues'),
          icon: <CircleDot strokeWidth={1.75} />,
          count: openIssues,
        },
        {
          value: 'pipelines',
          label: (
            <span className="inline-flex items-center gap-1.5">
              {t('tabs.pipelines')}
              {latest ? <CheckGlyph status={latest.status} size={12} /> : null}
            </span>
          ),
          icon: <CirclePlay strokeWidth={1.75} />,
        },
        {
          value: 'terminal',
          label: t('tabs.terminal'),
          icon: <SquareTerminal strokeWidth={1.75} />,
        },
      ]}
    />
  );
}
