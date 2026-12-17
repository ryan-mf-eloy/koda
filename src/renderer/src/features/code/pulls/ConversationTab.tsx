import { GitMerge } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PullRequestView as PullRequest } from '@/services/code';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, Checkbox, Input, toast } from '@/design-system/primitives';
import { useAgents } from '../hooks/use-agents';
import { useState } from 'react';
import { prKey } from '../store/review-store';
import { legacyEntityId, useCommand, type PagedQueryResult } from '@/services';
import { pullInput, type Project } from '@/services/code';
import { MoreRows } from '../shared/CodeQueryState';
import { CommandError } from '../shared/CommandError';
import { ProjectSettings } from '../projects/ProjectSettings';
import { CommentBox } from './CommentBox';
import { ReviewThread } from './ReviewThread';
import { TimelineEvent } from './TimelineEvent';

export interface ConversationTabProps {
  pr: PullRequest;
  repo: Project;
  timeline: PagedQueryResult<unknown>;
  userName: string;
}

/** Description, timeline of reviews and threads, and the comment box. */
export function ConversationTab({ pr, userName, repo, timeline: page }: ConversationTabProps) {
  const { t } = useTranslation('code');
  const { byId } = useAgents();
  const ask = useCommand('code.requestReview');
  const send = useCommand('code.sendCommentsToAgent');
  const [selected, select] = useState<string[]>([]);
  const [login, setLogin] = useState('');
  const [settings, showSettings] = useState(false);
  const input = pullInput(pr.repoId, pr.number);
  const agent = repo.reviewerAgentId ? byId.get(legacyEntityId(repo.reviewerAgentId)) : undefined;
  const ids = pr.comments
    .flatMap((c) => [c, ...(c.replies ?? [])])
    .filter((c) => selected.includes(c.id))
    .map((c) => c.id);
  async function request(reviewer: { login: string } | { agentId: string }) {
    const result = await ask.run({ ...input, reviewer });
    if (result) {
      setLogin('');
      toast({ title: t('review.requested'), tone: 'success' });
    }
  }
  async function sendSelected() {
    const result = await send.run({ ...input, commentIds: ids });
    if (result) {
      select([]);
      toast({ title: t('notes.sent'), tone: 'success' });
    }
  }
  function choose(id: string, name: string) {
    return (
      <Checkbox
        label={t('review.include', { name })}
        disabled={send.state === 'pending'}
        checked={selected.includes(id)}
        onCheckedChange={(v) =>
          select((old) => (v ? [...old, id] : old.filter((item) => item !== id)))
        }
      />
    );
  }
  const key = prKey(pr.repoId, pr.number);
  const timeline = [...pr.comments].sort((a, b) => a.at.localeCompare(b.at));
  const shown = timeline.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);
  const description = { id: 'description', author: pr.author, at: pr.createdAt, body: pr.body };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-5">
      <TimelineEvent comment={{ ...description, review: undefined }} />
      {pr.state !== 'merged' && pr.state !== 'closed' && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line p-3 text-sm">
          {agent && <AgentAvatar agent={agent} size="sm" showStatus={false} />}
          <Button
            size="sm"
            disabled={ask.state === 'pending'}
            onClick={() =>
              repo.reviewerAgentId
                ? void request({ agentId: repo.reviewerAgentId })
                : showSettings(true)
            }
          >
            {agent
              ? t('review.ask', { name: agent.name })
              : repo.reviewerAgentId
                ? t('review.askDefault')
                : t('pipelines.choose')}
          </Button>
          <div className="flex flex-1 items-center gap-2">
            <Input
              value={login}
              maxLength={256}
              aria-label={t('review.login')}
              placeholder={t('review.login')}
              disabled={ask.state === 'pending'}
              onChange={(e) => setLogin(e.target.value)}
            />
            <Button
              size="sm"
              disabled={!login.trim() || ask.state === 'pending'}
              onClick={() => void request({ login: login.trim() })}
            >
              {t('review.request')}
            </Button>
          </div>
          <CommandError error={ask.error} />
          {settings && <ProjectSettings repoId={repo.id} onClose={() => showSettings(false)} />}
        </div>
      )}
      {timeline.map((comment) => (
        <div className="space-y-2" key={comment.id}>
          {comment.path || comment.threadId ? (
            <div className="pl-10">
              <ReviewThread
                thread={comment}
                subject={input}
                context
                cacheKey={`${key}:${comment.path}`}
                userName={userName}
              />
            </div>
          ) : (
            <TimelineEvent comment={comment} />
          )}
          <div className="flex flex-wrap gap-2 pl-10">
            {choose(comment.id, comment.author.name)}
            {comment.replies?.map((reply) => (
              <span key={reply.id}>{choose(reply.id, reply.author.name)}</span>
            ))}
          </div>
        </div>
      ))}
      {pr.commentCount != null && pr.commentCount > shown && (
        <p className="text-xs text-fg-muted">
          {t('issues.partial', { shown, total: pr.commentCount })}
        </p>
      )}
      <MoreRows query={page} />
      {timeline.length > 0 && (
        <div>
          <Button
            size="sm"
            disabled={!ids.length || ids.length > 1000}
            loading={send.state === 'pending'}
            onClick={() => void sendSelected()}
          >
            {t('review.sendSelected', { count: ids.length })}
          </Button>
          <CommandError error={send.error} />
        </div>
      )}
      {pr.state === 'merged' ? (
        <div className="flex items-center gap-2 pl-2 text-sm text-fg-secondary">
          <span className="flex size-6 items-center justify-center rounded-full bg-ai-soft text-ai">
            <GitMerge strokeWidth={1.75} className="size-3.5" />
          </span>
          {t('pulls.mergedEvent', { branch: pr.targetBranch })}
        </div>
      ) : null}
      <div className="mt-2 border-t border-line pt-5">
        <CommentBox
          headSha={pr.headSha}
          repoId={pr.repoId}
          number={pr.number}
          userName={userName}
        />
      </div>
    </div>
  );
}
