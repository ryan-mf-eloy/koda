import { GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Repo } from '@/domain';
import type { StatusSnapshotEntity } from '@/services';
import { StatusGlyph } from '@/design-system/primitives';
import { ciStatus } from '../lib/ci';
import { BranchPopover } from './BranchPopover';
import { Hidden, StatusItem } from './StatusItem';

export interface BranchItemProps {
  branch?: string;
  ci?: StatusSnapshotEntity['ci'];
  repos: Repo[];
  measure?: boolean;
}

/** Current worktree branch in mono with its CI glyph. */
export function BranchItem({ branch, ci, repos, measure }: BranchItemProps) {
  const { t } = useTranslation('statusbar');
  if (!branch) return null;
  const repo = repos.find((r) => r.worktrees.some((w) => w.branch === branch));
  const worktree = repo?.worktrees.find((w) => w.branch === branch);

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
