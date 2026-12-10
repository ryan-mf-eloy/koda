import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import type { Agent, TaskEvent } from '@/domain';
import { Avatar } from '@/design-system/primitives';
import { AgentAvatar } from '@/design-system/mascots';
import { listItem, useVariants } from '@/design-system/motion';
import { formatRelative } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { parseEvent } from '../lib/meta';

export interface TaskActivityProps {
  events: TaskEvent[];
  agents: Map<string, Agent>;
  userName: string;
}

/** Timeline of what happened: system-ish events inline, comments as quiet bubbles. */
export function TaskActivity({ events, agents, userName }: TaskActivityProps) {
  const { t, i18n } = useTranslation('tasks');
  const variants = useVariants(listItem);

  const describe = (text: string): { line: string; comment: boolean } => {
    const parsed = parseEvent(text);
    switch (parsed.kind) {
      case 'created':
        return { line: t('activity.created'), comment: false };
      case 'status':
        return {
          line: t('activity.status', { status: t(`status.${parsed.status}`) }),
          comment: false,
        };
      case 'priority':
        return {
          line: t('activity.priority', { priority: t(`priority.${parsed.priority}`) }),
          comment: false,
        };
      case 'assigned': {
        const agent = agents.get(parsed.agentId);
        return {
          line: agent ? t('activity.assigned', { name: agent.name }) : t('activity.unassigned'),
          comment: false,
        };
      }
      default: {
        // Data events that read like actions ("moved it to…") stay inline; sentences are comments.
        const comment = /[.?!…]$/.test(parsed.text);
        return { line: parsed.text, comment };
      }
    }
  };

  return (
    <ol className="relative flex flex-col gap-3 before:absolute before:top-2 before:bottom-2 before:left-[9px] before:w-px before:bg-line">
      <AnimatePresence initial={false}>
        {events.map((event) => {
          const agent = event.actor.kind === 'agent' ? agents.get(event.actor.agentId) : undefined;
          const name = event.actor.kind === 'user' ? userName : (agent?.name ?? t('unknownAgent'));
          const { line, comment } = describe(event.text);
          return (
            <motion.li
              key={event.id}
              variants={variants}
              initial="hidden"
              animate="visible"
              className="relative flex gap-2.5"
            >
              <span className="relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full bg-overlay">
                {agent ? (
                  <AgentAvatar agent={agent} size="sm" showStatus={false} animated={false} />
                ) : (
                  <Avatar name={userName} size="sm" />
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1 pt-px">
                <p className="text-xs text-fg-muted">
                  <span className="font-medium text-fg-secondary">{name}</span>{' '}
                  {comment ? null : <span>{line}</span>}
                  <span className="text-fg-faint"> · </span>
                  <time dateTime={event.at} className="tabular">
                    {formatRelative(event.at, new Date(), i18n.language)}
                  </time>
                </p>
                {comment ? (
                  <p
                    className={cn(
                      'rounded-lg px-2.5 py-1.5 text-sm text-fg',
                      event.actor.kind === 'user' ? 'bg-selected' : 'bg-surface',
                    )}
                  >
                    {line}
                  </p>
                ) : null}
              </div>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ol>
  );
}
