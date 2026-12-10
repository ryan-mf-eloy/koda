import { GitPullRequest, MessageSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { PullRequest, Repo, Worktree } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { KeyValue, StatusGlyph } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { useAgents } from '../hooks/use-agents';
import { overallChecks } from '../lib/merge-state';
import { worktreePull } from '../lib/worktree-pull';
import { CheckGlyph } from '../shared/CheckGlyph';
import { PanelSection } from '../shared/PanelSection';
import { PullStateIcon } from '../pulls/PullStateIcon';

export interface WorktreePanelProps {
  repo: Repo;
  worktree: Worktree;
  /** Defaults to the PR linked to the worktree. */
  pullRequest?: PullRequest;
  /** A pull request opened from the commit panel in this session (not in the fixtures). */
  openedPr?: { number: number; title: string };
}

/** Right panel of the Changes view: who is working here, the branch's PR and its checks. */
export function WorktreePanel({ repo, worktree, openedPr, ...props }: WorktreePanelProps) {
  const { t } = useTranslation('code');
  const pulls = useResource(() => services.code.pullRequests(repo.id), [repo.id]);
  const pullRequest = props.pullRequest ?? worktreePull(pulls.data, worktree);
  const { byId } = useAgents();
  const conversations = useResource(() => services.chat.conversations(), []);
  const sessions = (conversations.data ?? []).filter((c) => worktree.sessionIds.includes(c.id));
  const checks = pullRequest ? overallChecks(pullRequest.checks) : 'none';

  return (
    <div className="flex flex-col gap-5 p-3">
      <PanelSection title={t('panel.worktree')}>
        <KeyValue
          className="px-1"
          items={[
            {
              label: t('panel.status'),
              value: (
                <span className="inline-flex items-center gap-1.5">
                  <StatusGlyph status={worktree.status} size={12} />
                  {t(`worktreeStatus.${worktree.status}`)}
                </span>
              ),
            },
            {
              label: t('panel.branch'),
              value: <span className="font-mono text-xs">{worktree.branch}</span>,
            },
            {
              label: t('panel.base'),
              value: <span className="font-mono text-xs">{worktree.baseBranch}</span>,
            },
            {
              label: t('panel.path'),
              value: (
                <span className="font-mono text-xs">
                  ~/code/{repo.owner}/{repo.name}
                </span>
              ),
            },
          ]}
        />
      </PanelSection>
      <PanelSection title={t('panel.sessions', { count: sessions.length })}>
        <div className="flex flex-col">
          {sessions.map((session) => {
            const agent = byId.get(session.agentIds[0] ?? '');
            return (
              <Link
                key={session.id}
                to={`/chat/${session.id}`}
                className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-hover"
              >
                {agent ? (
                  <AgentAvatar agent={agent} size="sm" />
                ) : (
                  <MessageSquare strokeWidth={1.75} className="size-4" />
                )}
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-sm text-fg">{session.title}</span>
                  <span className="truncate text-xs text-fg-muted">{session.preview}</span>
                </span>
              </Link>
            );
          })}
          {sessions.length === 0 ? (
            <p className="px-1 text-xs text-fg-muted">{t('panel.noSessions')}</p>
          ) : null}
        </div>
      </PanelSection>
      <PanelSection title={t('panel.pullRequest')}>
        {pullRequest ? (
          <Link
            to={`/code/${repo.id}/pulls/${pullRequest.number}`}
            className="flex items-start gap-2 rounded-md border border-line bg-surface p-2.5 hover:bg-hover"
          >
            <PullStateIcon state={pullRequest.state} />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm text-fg">{pullRequest.title}</span>
              <span className="flex items-center gap-1.5 text-xs text-fg-muted">
                #{pullRequest.number}
                {checks !== 'none' ? <CheckGlyph status={checks} size={12} /> : null}
                {checks !== 'none' ? t(`checksSummary.${checks}`) : null}
              </span>
            </span>
          </Link>
        ) : openedPr ? (
          <Link
            to={`/code/${repo.id}/pulls`}
            className="flex items-start gap-2 rounded-md border border-line bg-surface p-2.5 hover:bg-hover"
          >
            <PullStateIcon state="open" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm text-fg">{openedPr.title}</span>
              <span className="text-xs text-fg-muted">
                #{openedPr.number} · {t('panel.justOpened')}
              </span>
            </span>
          </Link>
        ) : (
          <p className="flex items-center gap-1.5 px-1 text-xs text-fg-muted">
            <GitPullRequest strokeWidth={1.75} className="size-3.5" />
            {t('panel.noPullRequest')}
          </p>
        )}
      </PanelSection>
    </div>
  );
}
