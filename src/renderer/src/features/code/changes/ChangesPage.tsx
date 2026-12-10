import { FileDiff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Mascot } from '@/design-system/mascots';
import { EmptyState } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { useAgents } from '../hooks/use-agents';
import { usePullRequests } from '../hooks/use-pull-requests';
import { useRepo } from '../hooks/use-repo';
import { useWorktreeChanges } from '../hooks/use-worktree-changes';
import { worktreePull } from '../lib/worktree-pull';
import { useChangesStore } from '../store/changes-store';
import { DiffViewer } from '../diff/DiffViewer';
import { CodeFrame } from '../shared/CodeFrame';
import { RepoPanel } from '../shared/RepoPanel';
import { BranchRow } from './BranchRow';
import { ChangeNotes } from './ChangeNotes';
import { ChangesSkeleton } from './ChangesSkeleton';
import { CleanWorktree } from './CleanWorktree';
import { CommitPanel } from './CommitPanel';
import { FileList } from './FileList';
import { WorktreePanel } from './WorktreePanel';

/** `/code/:repoId/changes/:worktreeId` — file list, diff and commit panel. */
export function ChangesPage() {
  const { repoId = '', worktreeId = '' } = useParams();
  const { t } = useTranslation('code');
  const { repo, worktree } = useRepo(repoId, worktreeId);
  // A worktree of another repository is treated as missing instead of mixing both repos' data.
  const known = !!repo?.worktrees.some((w) => w.id === worktreeId);
  usePageTab({
    title: worktree && known ? worktree.name : t('tabs.changes'),
    icon: <FileDiff strokeWidth={1.75} />,
  });

  const source = useResource(() => services.code.sourceControl(worktreeId), [worktreeId]);
  const pulls = usePullRequests(repoId);
  const user = useResource(() => services.session.user(), []);
  const conversations = useResource(() => services.chat.conversations(), []);
  const { byId } = useAgents();
  const setActiveWorktree = useChangesStore((s) => s.setActiveWorktree);
  const addNote = useChangesStore((s) => s.addNote);
  const [selected, setSelected] = useState<string>();

  useEffect(() => {
    if (known) setActiveWorktree(repoId, worktreeId);
  }, [known, setActiveWorktree, repoId, worktreeId]);

  const pullRequest = worktreePull(pulls.data, worktree);
  const changes = useWorktreeChanges(source.data, !!pullRequest);
  const nextPrNumber = Math.max(0, ...(pulls.data ?? []).map((pr) => pr.number)) + 1;
  const openedPr =
    changes?.flow.createdPr !== undefined
      ? {
          number: changes.flow.createdPr,
          title: changes.commits[0]?.message.split('\n')[0] ?? '',
        }
      : undefined;
  const userName = user.data?.name ?? '';
  const session = conversations.data?.find((c) => c.id === worktree?.sessionIds[0]);
  const agentName = byId.get(session?.agentIds[0] ?? '')?.name;

  const files = changes ? [...changes.staged, ...changes.unstaged] : [];
  const index = Math.max(
    0,
    files.findIndex((file) => file.path === selected),
  );
  const current = files[index];
  const diff = current ? changes?.diffs.get(current.path) : undefined;

  let body;
  if (source.status !== 'ready' || !repo || !worktree) {
    body = <ChangesSkeleton />;
  } else if (!known || !source.data || !changes) {
    body = (
      <EmptyState
        className="h-full"
        icon={
          <Mascot
            spec={{ seed: 'no-wt', shape: 'bean', hue: 'sky', accessory: 'none' }}
            size="xl"
          />
        }
        title={t('changes.missing')}
        description={t('changes.missingHint')}
      />
    );
  } else {
    const state = source.data;
    body = (
      <div className="flex min-h-0 flex-1">
        <aside
          className="flex w-60 shrink-0 flex-col border-r border-line @4xl/code:w-[280px]"
          aria-label={t('changes.files', { count: files.length })}
        >
          <BranchRow
            branch={state.branch}
            baseBranch={state.baseBranch}
            ahead={changes.flow.ahead}
            behind={state.behind}
            added={worktree.added}
            removed={worktree.removed}
          />
          {files.length > 0 ? (
            <FileList
              worktreeId={worktreeId}
              changes={changes}
              selectedPath={current?.path}
              onSelect={setSelected}
            />
          ) : (
            <p className="flex-1 px-3 py-4 text-xs text-fg-muted">{t('changes.noFiles')}</p>
          )}
          <CommitPanel
            repo={repo}
            state={state}
            changes={changes}
            userName={userName}
            prNumber={pullRequest?.number}
            nextPrNumber={nextPrNumber}
          />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          {diff ? (
            <DiffViewer
              key={diff.path}
              className="flex-1"
              file={diff}
              cacheKey={`${worktreeId}:${diff.path}`}
              userName={userName}
              onPrev={index > 0 ? () => setSelected(files[index - 1]?.path) : undefined}
              onNext={
                index < files.length - 1 ? () => setSelected(files[index + 1]?.path) : undefined
              }
              renderNotes={(side, line) => {
                const notes = changes.notes.filter(
                  (n) => n.path === diff.path && n.side === side && n.line === line,
                );
                return notes.length ? (
                  <ChangeNotes scope={worktreeId} notes={notes} agentName={agentName} />
                ) : null;
              }}
              onAddNote={(side, line, body) =>
                addNote(worktreeId, {
                  id: `note-${Date.now()}`,
                  author: { name: userName, kind: 'human' },
                  at: new Date().toISOString(),
                  body,
                  path: diff.path,
                  line,
                  side,
                })
              }
            />
          ) : (
            <CleanWorktree />
          )}
        </div>
      </div>
    );
  }

  return (
    <CodeFrame repoId={repoId} tab="changes" worktreeId={worktreeId}>
      {body}
      {repo && worktree && known ? (
        <RightPanelContent>
          <WorktreePanel
            repo={repo}
            worktree={worktree}
            pullRequest={pullRequest}
            openedPr={openedPr}
          />
        </RightPanelContent>
      ) : repo ? (
        <RightPanelContent>
          <RepoPanel repo={repo} />
        </RightPanelContent>
      ) : null}
    </CodeFrame>
  );
}
