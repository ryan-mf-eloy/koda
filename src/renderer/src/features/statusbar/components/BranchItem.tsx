import { GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Repo } from '@/domain';
import { legacyEntityId, type StatusSnapshotEntity } from '@/services';
import { StatusGlyph } from '@/design-system/primitives';
import { ciStatus } from '../lib/ci';
import { BranchPopover } from './BranchPopover';
import { Hidden, StatusItem } from './StatusItem';

export interface BranchItemProps {
  branch?: string;
  worktreeId?: string | undefined;
  ci?: StatusSnapshotEntity['ci'];
  repos: Repo[];
  measure?: boolean;
}

/** Current worktree branch in mono with its CI glyph. */
export function BranchItem({ branch, ci, repos, measure, worktreeId }: BranchItemProps) {
  const { t } = useTranslation('statusbar');
  if (!branch) return null;
  const id = worktreeId && legacyEntityId(worktreeId);
  const matches = repos.flatMap((repo) =>
    repo.worktrees
      .filter((w) => (id ? w.id === id : w.branch === branch))
      .map((worktree) => ({ repo, worktree })),
  );
  const match = matches.length === 1 ? matches[0] : undefined;
  const repo = match?.repo,
    worktree = match?.worktree;

  return (
    <StatusItem
      measure={measure}
      align="end"
      popover={
        repo && worktree ? <BranchPopover repo={repo} worktree={worktree} ci={ci} /> : undefined
      }
    >
      <GitBranch strokeWidth={1.75} />
      {measure ? null : <Hidden space="after">{t('branch.prefix')}</Hidden>}
      <span className="max-w-44 truncate font-mono text-2xs">{branch}</span>
      {ci ? <StatusGlyph status={ciStatus[ci]} size={12} label={t(`branch.ci.${ci}`)} /> : null}
    </StatusItem>
  );
}
