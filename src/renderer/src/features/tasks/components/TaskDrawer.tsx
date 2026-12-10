import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Task } from '@/domain';
import { Drawer, Separator } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { useTasksStore } from '../store/tasks-store';
import { CommentBox } from './CommentBox';
import { DrawerSection } from './DrawerSection';
import { TaskActivity } from './TaskActivity';
import { TaskDescription } from './TaskDescription';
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
  const { t } = useTranslation('tasks');
  const update = useTasksStore((state) => state.update);
  const comment = useTasksStore((state) => state.comment);
  const user = useResource(() => services.session.user(), []);
  const [shown, setShown] = useState(task);
  if (task && task !== shown) setShown(task);

  const current = task ?? shown;
  const agent = current?.assigneeAgentId ? agentMap.get(current.assigneeAgentId) : undefined;

  const send = (text: string) => {
    if (!current) return;
    comment(current.id, text);
    if (agent) {
      const id = current.id;
      const actor = { kind: 'agent', agentId: agent.id } as const;
      // Mock reply so the conversation feels alive.
      window.setTimeout(() => comment(id, t('activity.ack'), actor), 1400);
    }
  };

  return (
    <Drawer
      open={Boolean(task)}
      onOpenChange={(open) => (open ? undefined : onClose())}
      width={520}
      title={current ? `${current.key} ${current.title}` : t('title')}
      header={current ? <TaskDrawerHeader task={current} /> : undefined}
      bodyClassName="p-0"
      footer={current ? <CommentBox onSubmit={send} /> : undefined}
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
          <DrawerSection title={t('fields.description')}>
            <TaskDescription markdown={current.description} />
          </DrawerSection>
          <DrawerSection
            title={t('subtasks.title')}
            meta={current.subtasks.length > 0 ? current.subtasks.length : undefined}
          >
            <TaskSubtasks task={current} />
          </DrawerSection>
          <DrawerSection title={t('links.title')}>
            <TaskLinks links={current.links} />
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
