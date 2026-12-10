import { Link } from 'react-router';
import type { Task } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { StatusGlyph, Timestamp, Tooltip, type AgentStatus } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useAgent } from '../store/use-agents';

export interface HomeTaskRowProps {
  task: Task;
  /** The agent whose panel lists the row; a task owned by another agent shows that owner. */
  agentId?: string;
}

const glyph: Record<Task['status'], AgentStatus> = {
  backlog: 'idle',
  'needs-you': 'needs-you',
  'in-progress': 'working',
  'in-review': 'working',
  planned: 'queued',
  done: 'done',
  cancelled: 'idle',
};

/** Compact task row: status glyph, key, title, owner when delegated, time. Links to the task. */
export function HomeTaskRow({ task, agentId }: HomeTaskRowProps) {
  const delegated = task.assigneeAgentId && task.assigneeAgentId !== agentId;
  const owner = useAgent(delegated ? (task.assigneeAgentId ?? '') : '').data;
  const closed = task.status === 'done' || task.status === 'cancelled';
  return (
    <Link
      to={`/tasks/${task.id}`}
      className={cn(
        'group flex h-row items-center gap-2 rounded-md px-2 text-sm outline-none',
        'transition-colors duration-(--duration-fast) hover:bg-hover focus-visible:outline-2 focus-visible:outline-ring',
      )}
    >
      <StatusGlyph status={glyph[task.status]} size={14} />
      <span className="shrink-0 font-mono text-2xs text-fg-muted">{task.key}</span>
      <span
        className={cn('min-w-0 flex-1 truncate', closed ? 'text-fg-muted' : 'text-fg')}
        title={task.title}
      >
        {task.title}
      </span>
      {owner ? (
        <Tooltip content={owner.name}>
          <span className="shrink-0">
            <AgentAvatar agent={owner} size="sm" showStatus={false} animated={false} />
          </span>
        </Tooltip>
      ) : null}
      <Timestamp date={task.updatedAt} className="shrink-0 text-xs" />
    </Link>
  );
}
