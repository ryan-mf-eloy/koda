import { Link } from 'react-router';
import type { Agent, Task } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { rowLink } from '../lib/styles';

export interface TaskLinkProps {
  task: Task;
  agent?: Agent;
}

/** One task waiting on the user: who asked, what, and its key. Opens the task. */
export function TaskLink({ task, agent }: TaskLinkProps) {
  return (
    <Link to={`/tasks/${task.id}`} className={rowLink}>
      {agent ? (
        <AgentAvatar agent={agent} size="sm" showStatus={false} animated={false} label={null} />
      ) : (
        <span
          aria-hidden
          className="size-6 shrink-0 rounded-full border border-dashed border-line-strong"
        />
      )}
      <span className="min-w-0 flex-1 truncate text-fg">{task.title}</span>
      <span className="shrink-0 font-mono text-xs text-fg-muted">{task.key}</span>
    </Link>
  );
}
