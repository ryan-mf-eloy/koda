import { Columns3, List, ListChecks, Plus } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import type { Task, TaskStatus } from '@/domain';
import { Button, Page, PageHeader, SegmentedControl } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { activeFilterCount, filterTasks } from '../lib/filters';
import { useTasksStore } from '../store/tasks-store';
import { useTasksView, type TasksView } from '../store/view-store';
import { TaskBoard } from './TaskBoard';
import { TaskDrawer } from './TaskDrawer';
import { TaskList } from './TaskList';
import { NewTaskDialog } from './NewTaskDialog';
import { TasksEmpty } from './TasksEmpty';
import { TasksSidePanel } from './TasksSidePanel';
import { TasksSkeleton } from './TasksSkeleton';
import { TasksToolbar } from './TasksToolbar';
import { useNewParam } from './use-new-param';

/** `/tasks` and `/tasks/:taskId`: board or list, with the task drawer over it. */
export function TasksPage() {
  const { t } = useTranslation('tasks');
  const navigate = useNavigate();
  const { taskId } = useParams<{ taskId: string }>();

  const load = useResource(async () => {
    const [tasks, agents] = await Promise.all([services.tasks.list(), services.agents.list()]);
    useTasksStore.getState().seed(tasks, agents);
    return true;
  }, []);
  const ready = load.status === 'ready';

  const tasks = useTasksStore((state) => state.tasks);
  const agents = useTasksStore((state) => state.agents);
  const view = useTasksView();
  const openNew = useCallback((open: boolean) => useTasksView.getState().setNewTaskOpen(open), []);
  useNewParam(view.newTaskOpen, openNew);
  const agentMap = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);
  const visible = useMemo(
    () =>
      filterTasks(tasks, { filters: view.filters, query: view.query, showClosed: view.showClosed }),
    [tasks, view.filters, view.query, view.showClosed],
  );
  const selected = taskId ? tasks.find((task) => task.id === taskId) : undefined;
  const openCount = tasks.filter((task) => task.status !== 'done' && task.status !== 'cancelled');

  usePageTab({
    title: selected ? `${selected.key} · ${t('title')}` : t('title'),
    icon: <ListChecks strokeWidth={1.75} />,
    state: tasks.some((task) => task.status === 'needs-you') ? 'needs-you' : undefined,
  });

  const openTask = useCallback((task: Task) => navigate(`/tasks/${task.id}`), [navigate]);
  const addIn = useCallback(
    (status: TaskStatus) => view.setNewTaskOpen(true, status),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store actions are stable
    [],
  );
  const filtered = activeFilterCount(view.filters) > 0 || view.query.trim() !== '';
  const lead = agentMap.get('nova');

  let body;
  if (!ready) body = <TasksSkeleton />;
  else if (tasks.length === 0)
    body = (
      <TasksEmpty
        kind="none"
        lead={lead}
        onCreate={() => view.setNewTaskOpen(true)}
        onClearFilters={view.clearFilters}
      />
    );
  else if (visible.length === 0 && filtered)
    body = (
      <TasksEmpty
        kind="filtered"
        lead={lead}
        onCreate={() => view.setNewTaskOpen(true)}
        onClearFilters={view.clearFilters}
      />
    );
  else if (view.view === 'board')
    body = (
      <TaskBoard
        tasks={visible}
        agents={agentMap}
        showClosed={view.showClosed}
        onOpen={openTask}
        onAdd={addIn}
      />
    );
  else
    body = (
      <div className="h-full overflow-y-auto">
        <TaskList
          tasks={visible}
          agents={agentMap}
          agentOrder={agents.map((agent) => agent.id)}
          selectedId={taskId}
          onOpen={openTask}
        />
      </div>
    );

  return (
    <Page>
      <PageHeader
        title={t('title')}
        icon={<ListChecks strokeWidth={1.75} />}
        count={ready ? openCount.length : undefined}
        actions={
          <>
            <SegmentedControl<TasksView>
              size="sm"
              aria-label={t('view.label')}
              value={view.view}
              onValueChange={view.setView}
              options={[
                { value: 'board', label: t('view.board'), icon: <Columns3 strokeWidth={1.75} /> },
                { value: 'list', label: t('view.list'), icon: <List strokeWidth={1.75} /> },
              ]}
            />
            <Button
              variant="primary"
              size="sm"
              icon={<Plus strokeWidth={1.75} />}
              onClick={() => view.setNewTaskOpen(true)}
              className="ml-1.5"
            >
              {t('newTask.button')}
            </Button>
          </>
        }
      />
      <TasksToolbar tasks={tasks} agents={agents} />
      <div className="min-h-0 flex-1">{body}</div>

      <TaskDrawer
        task={selected}
        agents={agents}
        agentMap={agentMap}
        onClose={() => navigate('/tasks')}
      />
      <NewTaskDialog agents={agents} />
      <RightPanelContent>
        <TasksSidePanel tasks={tasks} agents={agents} />
      </RightPanelContent>
    </Page>
  );
}
