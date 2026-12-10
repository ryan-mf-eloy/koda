import { Columns2, Eraser, Plus, SquareTerminal, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { TerminalSession } from '@/domain';
import { IconButton, Tooltip } from '@/design-system/primitives';
import { MascotLoader } from '@/design-system/mascots';
import { services, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { cn } from '@/shared/lib/cn';
import { useRepo } from '../hooks/use-repo';
import { WorktreePanel } from '../changes/WorktreePanel';
import { CodeFrame } from '../shared/CodeFrame';
import { TerminalViewport } from './TerminalViewport';

/** `/code/:repoId/terminal` — the worktree's terminal sessions (visual only). */
export function TerminalPage() {
  const { repoId = '' } = useParams();
  const { t } = useTranslation('code');
  usePageTab({ title: t('tabs.terminal'), icon: <SquareTerminal strokeWidth={1.75} /> });
  const { repo, worktree } = useRepo(repoId);
  const worktreeId = worktree?.id ?? '';
  const fixtures = useResource(() => services.code.terminals(worktreeId), [worktreeId]);
  const [local, setLocal] = useState<{ worktreeId: string; sessions: TerminalSession[] } | null>(
    null,
  );
  const [activeId, setActiveId] = useState<string>();
  const [split, setSplit] = useState(false);

  const sessions = local?.worktreeId === worktreeId ? local.sessions : (fixtures.data ?? []);
  const active = sessions.find((s) => s.id === activeId) ?? sessions[0];
  const second = split ? sessions.find((s) => s.id !== active?.id) : undefined;
  const update = (next: TerminalSession[]) => setLocal({ worktreeId, sessions: next });

  const add = () => {
    const session: TerminalSession = {
      id: `term-new-${Date.now()}`,
      title: 'zsh',
      cwd: sessions[0]?.cwd ?? '~',
      running: false,
      lines: [],
    };
    update([...sessions, session]);
    setActiveId(session.id);
  };

  return (
    <CodeFrame repoId={repoId} tab="terminal">
      <div
        className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-3"
        role="group"
        aria-label={t('terminal.sessions')}
      >
        {sessions.map((session) => (
          <div
            key={session.id}
            className={cn(
              'group flex h-7 items-center gap-1.5 rounded-md pr-1 pl-2.5 text-sm',
              session.id === active?.id
                ? 'bg-selected text-fg'
                : 'text-fg-muted hover:bg-hover hover:text-fg-secondary',
            )}
          >
            <button
              type="button"
              aria-pressed={session.id === active?.id}
              onClick={() => setActiveId(session.id)}
              className="flex items-center gap-1.5"
            >
              <SquareTerminal strokeWidth={1.75} className="size-3.5" />
              <span className="max-w-40 truncate">{session.title}</span>
              {session.running ? (
                <span aria-hidden className="size-1.5 animate-pulse-soft rounded-full bg-warning" />
              ) : null}
            </button>
            <IconButton
              size="sm"
              label={t('terminal.close', { name: session.title })}
              className="size-5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              onClick={() => update(sessions.filter((s) => s.id !== session.id))}
            >
              <X strokeWidth={1.75} />
            </IconButton>
          </div>
        ))}
        <Tooltip content={t('terminal.new')}>
          <IconButton size="sm" label={t('terminal.new')} onClick={add}>
            <Plus strokeWidth={1.75} />
          </IconButton>
        </Tooltip>
        <span className="flex-1" />
        <IconButton
          size="sm"
          label={t('terminal.split')}
          active={split}
          aria-pressed={split}
          onClick={() => setSplit((v) => !v)}
          disabled={sessions.length < 2}
        >
          <Columns2 strokeWidth={1.75} />
        </IconButton>
        <IconButton
          size="sm"
          label={t('terminal.clear')}
          disabled={!active}
          onClick={() =>
            active && update(sessions.map((s) => (s.id === active.id ? { ...s, lines: [] } : s)))
          }
        >
          <Eraser strokeWidth={1.75} />
        </IconButton>
      </div>
      {fixtures.status !== 'ready' ? (
        <MascotLoader variant="page" className="flex-1" />
      ) : active ? (
        <div
          className={cn(
            'grid min-h-0 flex-1',
            second ? 'grid-cols-2 divide-x divide-line' : 'grid-cols-1',
          )}
        >
          <TerminalViewport
            session={active}
            branch={worktree?.branch ?? ''}
            active
            className="min-h-0"
          />
          {second ? (
            <TerminalViewport
              session={second}
              branch={worktree?.branch ?? ''}
              active={false}
              className="min-h-0"
            />
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          onClick={add}
          className="m-4 flex flex-1 items-center justify-center rounded-lg bg-inset text-sm text-fg-muted hover:text-fg"
        >
          {t('terminal.empty')}
        </button>
      )}
      {repo && worktree ? (
        <RightPanelContent>
          <WorktreePanel repo={repo} worktree={worktree} />
        </RightPanelContent>
      ) : null}
    </CodeFrame>
  );
}
