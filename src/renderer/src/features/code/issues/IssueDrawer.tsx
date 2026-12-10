import { CircleCheck, ExternalLink, GitBranch } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Issue } from '@/domain';
import { BrandIcon } from '@/design-system/brands';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, Drawer, KeyValue, Timestamp, toast } from '@/design-system/primitives';
import { useAgents } from '../hooks/use-agents';
import { useReviewStore } from '../store/review-store';
import { LabelTag } from '../shared/LabelTag';
import { Markdown } from '../shared/Markdown';
import { AssignMenu } from './AssignMenu';
import { IssueComments } from './IssueComments';

export interface IssueDrawerProps {
  issue: Issue | undefined;
  open: boolean;
  onClose: () => void;
}

/** Issue details with "Assign to agent" (creates a task and a worktree, simulated). */
export function IssueDrawer({ issue, open, onClose }: IssueDrawerProps) {
  const { t } = useTranslation('code');
  const { byId } = useAgents();
  const key = issue ? `${issue.repoId}#${issue.number}` : '';
  const assignedNow = useReviewStore((s) => s.assigned[key]);
  const assign = useReviewStore((s) => s.assign);
  const [busy, setBusy] = useState(false);
  const assigneeId = assignedNow ?? issue?.assigneeAgentId;
  const assignee = assigneeId ? byId.get(assigneeId) : undefined;
  const branch = issue ? `fix/issue-${issue.number}` : '';

  const onAssign = (agentId: string) => {
    if (!issue) return;
    setBusy(true);
    setTimeout(() => {
      assign(key, agentId);
      setBusy(false);
      toast({
        title: t('issues.assigned', { name: byId.get(agentId)?.name ?? agentId }),
        description: t('issues.assignedDetail', { branch }),
        tone: 'success',
      });
    }, 800);
  };

  return (
    <Drawer
      open={open && !!issue}
      onOpenChange={(next) => !next && onClose()}
      width={480}
      closeLabel={t('common:actions.close')}
      title={issue ? `#${issue.number} ${issue.title}` : ''}
      description={issue ? t(`issues.source.${issue.source}`) : undefined}
      footer={
        issue ? (
          <>
            <Button
              variant="ghost"
              icon={<ExternalLink strokeWidth={1.75} />}
              onClick={() => toast({ title: t('issues.openedBrowser'), duration: 2000 })}
            >
              {t('issues.openInBrowser')}
            </Button>
            <AssignMenu loading={busy} onAssign={onAssign} />
          </>
        ) : null
      }
    >
      {issue ? (
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-2 text-xs text-fg-muted">
            <BrandIcon brand={issue.source} size={14} label={null} />
            <span>{t('issues.openedBy', { name: issue.author })}</span>
            <span aria-hidden>·</span>
            <Timestamp date={issue.createdAt} />
          </div>
          <Markdown className="text-base">{issue.body}</Markdown>
          <div className="flex flex-wrap gap-1">
            {issue.labels.map((label) => (
              <LabelTag key={label.name} name={label.name} hue={label.hue} />
            ))}
          </div>
          <KeyValue
            divided
            items={[
              { label: t('issues.state'), value: t(`issues.stateSingular.${issue.state}`) },
              {
                label: t('issues.assignee'),
                value: assignee ? (
                  <span className="inline-flex items-center gap-1.5">
                    <AgentAvatar agent={assignee} size="xs" showStatus={false} label={null} />
                    {assignee.name}
                  </span>
                ) : (
                  <span className="text-fg-muted">{t('issues.unassigned')}</span>
                ),
              },
            ]}
          />
          {assignedNow ? (
            <div className="flex animate-fade-up flex-col gap-2 rounded-lg border border-success-line bg-success-soft p-3 text-sm">
              <span className="inline-flex items-center gap-1.5 font-medium text-success">
                <CircleCheck strokeWidth={1.75} className="size-4" />
                {t('issues.assigned', { name: assignee?.name ?? '' })}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-fg-secondary">
                <GitBranch strokeWidth={1.75} className="size-3.5" />
                <span className="font-mono">{branch}</span>
              </span>
              <Link to="/tasks" className="text-xs text-info hover:underline">
                {t('issues.viewTask')}
              </Link>
            </div>
          ) : null}
          <IssueComments comments={issue.comments} />
        </div>
      ) : null}
    </Drawer>
  );
}
