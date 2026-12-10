import { GitBranch, GitCompareArrows } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, Tooltip } from '@/design-system/primitives';
import { useChat } from '../chat-context';
import { StatusLine } from './StatusLine';
import { useLiveStatus } from './use-live-status';

/** Session title, worktree branch chip, diff stat and a link to the changes page. */
export function SessionTitle() {
  const { t } = useTranslation('chat');
  const { conversation, lead, worktree, repo } = useChat();
  const status = useLiveStatus();
  return (
    <>
      {lead ? (
        <AgentAvatar agent={{ ...lead, mood: status.mood }} size="sm" label={lead.name} />
      ) : null}
      <h1 className="min-w-24 truncate text-base font-medium text-fg">{conversation.title}</h1>
      {worktree ? (
        <Tooltip content={t('header.branchOf', { repo: repo ? `${repo.owner}/${repo.name}` : '' })}>
          <span className="flex h-5 max-w-56 min-w-0 items-center gap-1 rounded-sm bg-hover px-1.5 font-mono text-xs text-fg-secondary">
            <GitBranch strokeWidth={1.75} className="size-3 shrink-0" />
            <span className="truncate">{worktree.branch}</span>
          </span>
        </Tooltip>
      ) : null}
      {worktree ? (
        <span
          className="shrink-0 font-mono text-xs tabular"
          aria-label={t('header.diffStat', { added: worktree.added, removed: worktree.removed })}
        >
          <span className="text-success">+{worktree.added}</span>{' '}
          <span className="text-danger">−{worktree.removed}</span>
        </span>
      ) : null}
      {status.live ? <StatusLine line={status.line} live className="lg:hidden 2xl:flex" /> : null}
      {worktree ? (
        <Tooltip content={t('header.openChanges')}>
          <Button variant="ghost" size="sm" asChild className="ml-1 shrink-0">
            <Link
              to={`/code/${worktree.repoId}/changes/${worktree.id}`}
              aria-label={t('header.openChanges')}
            >
              <GitCompareArrows strokeWidth={1.75} className="size-3.5" />
              {/* Icon only when the header is narrow, so the title keeps its room. */}
              <span className="hidden @2xl:inline">{t('header.openChanges')}</span>
            </Link>
          </Button>
        </Tooltip>
      ) : null}
    </>
  );
}
