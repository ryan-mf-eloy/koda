import { loadAgentViews, services, useResource } from '@/services';
import { useTasksStore } from './tasks-store';
import { useWorkflowStore } from './workflow-store';

/** Loads tasks, agents and the workflow into their stores once; every tasks screen starts here. */
export function useTaskData() {
  return useResource(async () => {
    const [tasks, agents, workflow] = await Promise.all([
      services.tasks.list(),
      loadAgentViews(),
      services.tasks.workflow(),
    ]);
    useWorkflowStore.getState().seed(workflow);
    useTasksStore.getState().seed(tasks, agents);
    return true;
  }, []);
}
