import { Zap } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, TaskEvent } from '@/domain';
import { Avatar } from '@/design-system/primitives';
import { AgentAvatar } from '@/design-system/mascots';
import { listItem, useVariants } from '@/design-system/motion';
import { formatRelative } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { eventState, parseEvent } from '../lib/meta';
import { useStateName } from '../lib/use-state-name';
import { useWorkflowStore } from '../store/workflow-store';
import { MentionText } from './MentionText';
import { StateGlyph } from './StateGlyph';

export interface TaskActivityProps {
  events: TaskEvent[];
  agents: Map<string, Agent>;
  userName: string;
}

/**
 * Timeline of what happened: changes inline, comments as quiet bubbles (with mentions), and moves
 * made by a workflow rule marked with a small automation glyph and the event that caused them.
 */
export function TaskActivity({ events, agents, userName }: TaskActivityProps) {
  const { t, i18n } = useTranslation('tasks');
  const variants = useVariants(listItem);
  const nameOf = useStateName();
  const states = useWorkflowStore((state) => state.states);
  const agentList = [...agents.values()];

  const describe = (text: string, auto: boolean): { line: ReactNode; comment: boolean } => {
    const parsed = parseEvent(text);
    switch (parsed.kind) {
      case 'created':
        return { line: t('activity.created'), comment: false };
      case 'status': {
        const state = eventState(parsed.stateId, states);
        return {
          line: (
            <>
              {auto ? t('activity.autoMovedTo') : t('activity.movedTo')}{' '}
              <span className="inline-flex items-center gap-1 align-[-2px] text-fg-secondary">
                {state ? <StateGlyph state={state} size={12} /> : null}
                {state ? nameOf(state) : parsed.stateId}
              </span>
            </>
          ),
          comment: false,
        };
      }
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

  const actorName = (actor: TaskEvent['actor'], agent: Agent | undefined) => {
    if (actor.kind === 'user') return userName;
    if (actor.kind === 'external') return actor.name;
    if (actor.kind === 'system') return t('activity.koda');
    return agent?.name ?? t('unknownAgent');
  };

  return (
    <ol className="relative flex flex-col gap-3 before:absolute before:top-2 before:bottom-2 before:left-[9px] before:w-px before:bg-line">
      <AnimatePresence initial={false}>
        {events.map((event) => {
          const agent = event.actor.kind === 'agent' ? agents.get(event.actor.agentId) : undefined;
          const name = actorName(event.actor, agent);
          const auto = Boolean(event.via);
          const { line, comment } = describe(event.text, auto);
          return (
            <motion.li
              key={event.id}
              variants={variants}
              initial="hidden"
              animate="visible"
              className="relative flex gap-2.5"
            >
              <span className="relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full bg-overlay">
                {auto ? (
                  <Zap strokeWidth={1.75} className="size-3 text-fg-muted" aria-hidden />
                ) : agent ? (
                  <AgentAvatar agent={agent} size="sm" showStatus={false} animated={false} />
                ) : (
                  <Avatar name={name} size="sm" />
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1 pt-px">
                <p className="text-xs text-fg-muted">
                  {auto ? (
                    <span className="sr-only">{t('activity.automatic')} </span>
                  ) : (
                    <span className="font-medium text-fg-secondary">{name} </span>
                  )}
                  {comment ? null : <span>{line}</span>}
                  {event.via ? (
                    <>
                      <span className="text-fg-faint"> · </span>
                      <span>{t(`via.${event.via}`)}</span>
                    </>
                  ) : null}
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
                    {typeof line === 'string' ? (
                      <MentionText text={line} agents={agentList} />
                    ) : (
                      line
                    )}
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
