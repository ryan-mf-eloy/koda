import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Task } from '@/domain';
import { Drawer, Separator, toast } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { useTimeouts } from '@/shared/hooks/use-timeouts';
import { mentionedIds } from '../lib/mentions';
import { useTasksStore } from '../store/tasks-store';
import { CommentBox } from './CommentBox';
import { DevelopmentSection } from './DevelopmentSection';
import { DrawerSection } from './DrawerSection';
import { TaskActivity } from './TaskActivity';
import { TaskDescriptionSection } from './TaskDescriptionSection';
import { TaskDrawerHeader } from './TaskDrawerHeader';
import { TaskLinks } from './TaskLinks';
import { TaskProperties } from './TaskProperties';
import { TaskSubtasks } from './TaskSubtasks';
import { TaskTitleEditor } from './TaskTitleEditor';
import { WaitingBanner } from './WaitingBanner';

export interface TaskDrawerProps {
  /** Task to show; undefined closes the drawer. */
  task: Task | undefined;
  agents: Agent[];
  agentMap: Map<string, Agent>;
  onClose: () => void;
}

/** 520px detail sheet over the board. Keeps showing the last task while it slides out. */
export function TaskDrawer({ task, agents, agentMap, onClose }: TaskDrawerProps) {
  const { t, i18n } = useTranslation('tasks');
  const update = useTasksStore((state) => state.update);
  const comment = useTasksStore((state) => state.comment);
  const { later } = useTimeouts();
  const user = useResource(() => services.session.user(), []);
  const [shown, setShown] = useState(task);
  if (task && task !== shown) setShown(task);

  const current = task ?? shown;

  // A click on a toast (e.g. "Undo" after an automatic move) is outside the modal drawer; it
  // must not close it.
  const onToast = useRef(false);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      onToast.current = Boolean(
        target?.closest('ol[aria-live]') && !target.closest('[role="dialog"]'),
      );
    };
    const onKeyDown = () => {
      onToast.current = false;
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);
  const agent = current?.assigneeAgentId ? agentMap.get(current.assigneeAgentId) : undefined;

  const send = (text: string) => {
    if (!current) return;
    comment(current.id, text);
    const mentioned = mentionedIds(text, agents).flatMap((id) => agentMap.get(id) ?? []);
    if (mentioned.length > 0) {
      const names = new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(
        mentioned.map((item) => item.name),
      );
      toast({ title: t('mentions.notified', { names, count: mentioned.length }) });
    }
    if (agent) {
      const id = current.id;
      const actor = { kind: 'agent', agentId: agent.id } as const;
      // Mock reply so the conversation feels alive.
      later(() => comment(id, t('activity.ack'), actor), 1400);
    }
  };

  return (
    <Drawer
      open={Boolean(task)}
      onOpenChange={(open) => {
        if (!open && !onToast.current) onClose();
      }}
      width={520}
      title={current ? `${current.key} ${current.title}` : t('title')}
      header={current ? <TaskDrawerHeader task={current} /> : undefined}
      bodyClassName="p-0"
      footer={current ? <CommentBox onSubmit={send} agents={agents} /> : undefined}
    >
      {current ? (
        <div className="flex flex-col gap-5 px-4 py-4">
          <TaskTitleEditor
            value={current.title}
            onCommit={(title) => update(current.id, { title })}
            className="-mx-1.5"
          />
          <TaskProperties task={current} agents={agents} />
          {current.status === 'needs-you' ? <WaitingBanner task={current} agent={agent} /> : null}
          <TaskDescriptionSection task={current} agents={agents} />
          <DrawerSection
            title={t('subtasks.title')}
            meta={current.subtasks.length > 0 ? current.subtasks.length : undefined}
          >
            <TaskSubtasks task={current} />
          </DrawerSection>
          <DevelopmentSection task={current} agentMap={agentMap} />
          <DrawerSection title={t('links.title')}>
            <TaskLinks
              links={
                current.development?.pull
                  ? current.links.filter((link) => link.kind !== 'pull-request')
                  : current.links
              }
            />
          </DrawerSection>
          <Separator />
          <DrawerSection title={t('activity.title')}>
            <TaskActivity
              events={current.events}
              agents={agentMap}
              userName={user.data?.name ?? t('common:you')}
            />
          </DrawerSection>
        </div>
      ) : null}
    </Drawer>
  );
}
