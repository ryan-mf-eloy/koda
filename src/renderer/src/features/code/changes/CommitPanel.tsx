import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Repo, SourceControlState } from '@/domain';
import { Button, controlFrame, Textarea, toast } from '@/design-system/primitives';
import { useRepoGitProfile } from '@/shared/git-profiles';
import { useReducedMotion } from '@/shared/preferences';
import type { WorktreeChanges } from '../hooks/use-worktree-changes';
import { openedPullRequest } from '../lib/opened-pull';
import { useChangesStore } from '../store/changes-store';
import { CommitButton, type CommitAlternative } from './CommitButton';
import { CommitIdentity } from './CommitIdentity';
import { RecentCommits } from './RecentCommits';
import { useTyping } from './use-typing';

export interface CommitPanelProps {
  repo: Repo;
  state: SourceControlState;
  changes: WorktreeChanges;
  userName: string;
  /** Existing pull request for this branch. */
  prNumber?: number;
  /** Number given to a pull request opened from the panel. */
  nextPrNumber: number;
}

const DELAY = { commit: 650, push: 1100, pr: 900 } as const;

/** Message box with "✦ Generate", the stateful primary button and the last commits. */
export function CommitPanel({
  repo,
  state,
  changes,
  userName,
  prNumber,
  nextPrNumber,
}: CommitPanelProps) {
  const { t } = useTranslation('code');
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const id = state.worktreeId;
  const message = useChangesStore((s) => s.messages[id] ?? '');
  const store = useChangesStore();
  const [busy, setBusy] = useState(false);
  const { typing, start } = useTyping((value) => store.setMessage(id, value));
  const initial = { ahead: state.ahead, pushed: false };
  const stagedPaths = changes.staged.map((change) => change.path);
  const pr = changes.flow.createdPr ?? prNumber;
  const { profile } = useRepoGitProfile(repo);
  const author = profile?.authorName ?? userName;

  const later = (ms: number, run: () => void) => {
    setBusy(true);
    setTimeout(() => {
      run();
      setBusy(false);
    }, ms);
  };

  const generate = () => {
    const names = stagedPaths.map((path) => path.split('/').pop()).join(', ');
    start(state.commitMessageDraft || t('commit.fallbackMessage', { files: names }), reduced);
  };

  const commit = (then?: () => void) =>
    later(DELAY.commit, () => {
      store.commit(id, stagedPaths, initial, author);
      toast({
        title: t('commit.committed', { count: stagedPaths.length }),
        tone: 'success',
        duration: 2500,
      });
      then?.();
    });

  const push = () =>
    later(DELAY.push, () => {
      store.push(id, initial);
      toast({
        title: t('commit.pushed', { branch: state.branch }),
        tone: 'success',
        duration: 2500,
      });
    });

  const primary = () => {
    switch (changes.stage) {
      case 'stage':
        store.setStaged(
          id,
          changes.unstaged.map((change) => change.path),
          true,
        );
        return;
      case 'commit':
        return commit();
      case 'push':
        return push();
      case 'create-pr':
        return later(DELAY.pr, () => {
          const worktree = repo.worktrees.find((w) => w.id === id);
          store.createPr(
            id,
            initial,
            openedPullRequest({
              repoId: repo.id,
              number: nextPrNumber,
              branch: state.branch,
              baseBranch: state.baseBranch,
              commitMessages: changes.commits.map((c) => c.message),
              author: userName,
              added: worktree?.added ?? 0,
              removed: worktree?.removed ?? 0,
              filesChanged: state.diffs.length,
              at: new Date().toISOString(),
            }),
          );
          toast({ title: t('commit.prCreated', { number: nextPrNumber }), tone: 'success' });
        });
      case 'view-pr':
        navigate(
          prNumber && pr === prNumber ? `/code/${repo.id}/pulls/${pr}` : `/code/${repo.id}/pulls`,
        );
        return;
    }
  };

  const alternative = (value: CommitAlternative) => {
    if (value === 'commit-push') {
      if (stagedPaths.length === 0 || !message.trim()) return;
      commit(() => later(DELAY.push, () => store.push(id, initial)));
    } else if (value === 'amend') {
      stagedPaths.forEach((path) => store.discard(id, path));
      toast({ title: t('commit.amended', { sha: changes.commits[0]?.sha ?? '' }), duration: 2500 });
    } else {
      const all = [...changes.staged, ...changes.unstaged].map((change) => change.path);
      all.forEach((path) => store.discard(id, path));
      toast({ title: t('commit.stashed', { count: all.length }), duration: 2500 });
    }
  };

  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-line p-3">
      <div className={controlFrame({ focus: 'within' })}>
        <Textarea
          autoGrow
          minRows={3}
          maxRows={8}
          value={message}
          aria-label={t('commit.message')}
          placeholder={t('commit.placeholder', { branch: state.branch })}
          onChange={(event) => store.setMessage(id, event.target.value)}
          className="rounded-b-none border-0 bg-transparent text-sm hover:border-0 focus-visible:ring-0"
          readOnly={typing}
        />
        <div className="flex justify-end px-1.5 pb-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="text-ai hover:text-ai"
            icon={<Sparkles strokeWidth={1.75} />}
            loading={typing}
            disabled={changes.staged.length === 0 && changes.unstaged.length === 0}
            onClick={generate}
          >
            {t('commit.generate')}
          </Button>
        </div>
      </div>
      <CommitIdentity repo={repo} />
      <CommitButton
        stage={changes.stage}
        busy={busy}
        stagedCount={stagedPaths.length}
        ahead={changes.flow.ahead}
        prNumber={pr}
        disabled={typing || (changes.stage === 'commit' && !message.trim())}
        onPrimary={primary}
        onAlternative={alternative}
      />
      {changes.stage === 'create-pr' && profile?.handle ? (
        <p className="px-1.5 text-xs text-fg-muted">
          {t('profile.openingAs', { handle: profile.handle })}
        </p>
      ) : null}
      <RecentCommits commits={changes.commits} />
    </div>
  );
}
