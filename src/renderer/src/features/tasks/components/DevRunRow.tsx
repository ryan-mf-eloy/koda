import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, AgentMood, TaskDevelopment } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { formatRelative } from '@/shared/lib/format';

export interface DevRunRowProps {
  run: NonNullable<TaskDevelopment['run']>;
  agent: Agent | undefined;
}

const moods: Record<NonNullable<TaskDevelopment['run']>['state'], AgentMood> = {
  working: 'working',
  waiting: 'waiting',
  finished: 'success',
  failed: 'error',
  stopped: 'idle',
};

/** The agent's run: live avatar, what it is doing in one line, when. Opens the conversation. */
export function DevRunRow({ run, agent }: DevRunRowProps) {
  const { t, i18n } = useTranslation('tasks');
  const body = (
    <>
      {agent ? (
        <AgentAvatar
          agent={agent}
          mood={moods[run.state]}
          size="sm"
          label={null}
          ringClassName="ring-canvas"
        />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* The Core writes a line only when the run finished (R4225). */}
        <span className="truncate text-sm text-fg">
          {run.summary || t(`dev.runLine.${run.state}`)}
        </span>
        <span className="truncate text-xs text-fg-muted">
          {agent?.name ?? t('unknownAgent')} · {t(`dev.run.${run.state}`)} ·{' '}
          <time dateTime={run.at}>{formatRelative(run.at, new Date(), i18n.language)}</time>
        </span>
      </div>
    </>
  );
  const className = 'flex min-h-10 items-center gap-2.5 rounded-md px-2 py-1.5';
  return run.href ? (
    <Link
      to={run.href}
      className={`${className} outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring`}
    >
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
