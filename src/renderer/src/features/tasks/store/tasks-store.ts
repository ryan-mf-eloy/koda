import { create } from 'zustand';
import type {
  Agent,
  Task,
  TaskEvent,
  TaskPriority,
  TaskStatus,
  WorkflowState,
  WorkflowTrigger,
} from '@/domain';
import { eventCode, mergeAssignments, nextTaskKey, stateIdOf, statesOrBuiltin } from '../lib/meta';
import { moveTask } from '../lib/move';
import { defaultState, ruleTarget } from '../lib/workflow';
import { useWorkflowStore } from './workflow-store';

export interface NewTaskInput {
  title: string;
  description: string;
  assigneeAgentId?: string;
  priority: TaskPriority;
  labels: string[];
  status: TaskStatus;
  /** A state of that kind; defaults to the first one. */
  stateId?: string;
}

/** What `applyTrigger` did, so the caller can say it and offer Undo. */
export interface AppliedTrigger {
  state: WorkflowState;
  undo: () => void;
}

interface TasksState {
  tasks: Task[];
  agents: Agent[];
  seeded: boolean;
  /** Loads fixtures once; later calls keep local edits. */
  seed: (tasks: Task[], agents: Agent[]) => void;
  /** Moves a task into a workflow state (board column), before `beforeId` or at the end. */
  move: (id: string, stateId: string, beforeId: string | null) => void;
  /**
   * Edits a task; state/assignee/priority changes are logged as by `actor` (default: the user).
   * `stateId` and `status` are kept in step: pass either one.
   */
  update: (
    id: string,
    patch: Partial<Omit<Task, 'id' | 'events'>>,
    actor?: TaskEvent['actor'],
  ) => void;
  add: (input: NewTaskInput) => Task;
  /**
   * Runs the workflow rule for `trigger` on a task: moves it to the rule's state and logs the move
   * with `via`. Returns null when the rule is off or the task is already there.
   */
  applyTrigger: (id: string, trigger: WorkflowTrigger) => AppliedTrigger | null;
  comment: (id: string, text: string, actor?: TaskEvent['actor']) => void;
  toggleSubtask: (id: string, subtaskId: string) => void;
  addSubtask: (id: string, title: string) => void;
}

let counter = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;
const now = () => new Date().toISOString();

const userEvent = (
  text: string,
  actor: TaskEvent['actor'] = { kind: 'user' },
  via?: WorkflowTrigger,
): TaskEvent => ({
  id: uid('ev'),
  at: now(),
  actor,
  text,
  ...(via ? { via } : {}),
});

/** The team's states (or one per kind while the workflow has not loaded). */
const currentStates = () => statesOrBuiltin(useWorkflowStore.getState().states);

/** Resolves a patch's `stateId`/`status` pair so both always agree. */
function syncState(task: Task, patch: Partial<Task>, states: WorkflowState[]): Partial<Task> {
  if (patch.stateId) {
    const state = states.find((candidate) => candidate.id === patch.stateId);
    return state ? { ...patch, status: state.category } : { ...patch, stateId: task.stateId };
  }
  if (patch.status && patch.status !== task.status) {
    return { ...patch, stateId: defaultState(states, patch.status).id };
  }
  return patch;
}
function withEvent(task: Task, event: TaskEvent): Task {
  return { ...task, events: [...task.events, event], updatedAt: event.at };
}

/** Task board state: the single source the board, list and drawer read from. */
export const useTasksStore = create<TasksState>()((set, get) => ({
  tasks: [],
  agents: [],
  seeded: false,
  seed: (tasks, agents) => {
    if (get().seeded) {
      set((state) => ({ agents, tasks: mergeAssignments(state.tasks, tasks) }));
      return;
    }
    set({ tasks, agents, seeded: true });
  },
  move: (id, stateId, beforeId) =>
    set((state) => {
      const current = state.tasks.find((task) => task.id === id);
      if (!current) return state;
      const states = currentStates();
      const target = states.find((candidate) => candidate.id === stateId);
      if (!target) return state;
      const changed = stateIdOf(current, states) !== stateId;
      const patch: Partial<Task> = changed
        ? {
            events: [...current.events, userEvent(eventCode.status(stateId))],
            updatedAt: now(),
            waitingReason: target.category === 'needs-you' ? current.waitingReason : undefined,
          }
        : {};
      const tasks = moveTask(state.tasks, id, stateId, beforeId, patch, states);
      return tasks === state.tasks ? state : { tasks };
    }),
  update: (id, rawPatch, actor) =>
    set((state) => ({
      tasks: state.tasks.map((task) => {
        if (task.id !== id) return task;
        const states = currentStates();
        const patch = syncState(task, rawPatch, states);
        let next: Task = { ...task, ...patch, updatedAt: now() };
        const nextState = stateIdOf(next, states);
        if (nextState !== stateIdOf(task, states)) {
          next = withEvent(next, userEvent(eventCode.status(nextState), actor));
        }
        if ('assigneeAgentId' in patch && patch.assigneeAgentId !== task.assigneeAgentId) {
          next = withEvent(next, userEvent(eventCode.assigned(patch.assigneeAgentId ?? ''), actor));
        }
        if (patch.priority && patch.priority !== task.priority) {
          next = withEvent(next, userEvent(eventCode.priority(patch.priority), actor));
        }
        return next;
      }),
    })),
  add: (input) => {
    const at = now();
    const states = currentStates();
    const state =
      states.find((candidate) => candidate.id === input.stateId) ??
      defaultState(states, input.status);
    const task: Task = {
      id: uid('task'),
      key: nextTaskKey(get().tasks),
      title: input.title,
      description: input.description,
      status: state.category,
      stateId: state.id,
      priority: input.priority,
      assigneeAgentId: input.assigneeAgentId,
      labels: input.labels,
      subtasks: [],
      links: [],
      events: [userEvent(eventCode.created)],
      source: 'koda',
      createdAt: at,
      updatedAt: at,
    };
    set((state) => ({ tasks: [task, ...state.tasks] }));
    return task;
  },
  applyTrigger: (id, trigger) => {
    const task = get().tasks.find((candidate) => candidate.id === id);
    if (!task) return null;
    const workflow = useWorkflowStore.getState();
    const target = ruleTarget({ ...workflow, states: currentStates() }, trigger, task);
    if (!target) return null;
    // Agent events are the agent's doing; Git events are logged as the assignee's when there is one.
    const actor: TaskEvent['actor'] = task.assigneeAgentId
      ? { kind: 'agent', agentId: task.assigneeAgentId }
      : { kind: 'user' };
    const moved: Task = withEvent(
      {
        ...task,
        stateId: target.id,
        status: target.category,
        waitingReason: target.category === 'needs-you' ? task.waitingReason : undefined,
      },
      userEvent(eventCode.status(target.id), actor, trigger),
    );
    set((state) => ({ tasks: state.tasks.map((item) => (item.id === id ? moved : item)) }));
    const undo = () =>
      set((state) => ({
        tasks: state.tasks.map((item) =>
          item.id === id
            ? {
                ...item,
                stateId: task.stateId,
                status: task.status,
                waitingReason: task.waitingReason,
                events: item.events.filter((event) => event.id !== moved.events.at(-1)?.id),
              }
            : item,
        ),
      }));
    return { state: target, undo };
  },
  comment: (id, text, actor = { kind: 'user' }) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id ? withEvent(task, { id: uid('ev'), at: now(), actor, text }) : task,
      ),
    })),
  toggleSubtask: (id, subtaskId) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id
          ? {
              ...task,
              updatedAt: now(),
              subtasks: task.subtasks.map((subtask) =>
                subtask.id === subtaskId ? { ...subtask, done: !subtask.done } : subtask,
              ),
            }
          : task,
      ),
    })),
  addSubtask: (id, title) =>
    set((state) => ({
      tasks: state.tasks.map((task) =>
        task.id === id
          ? {
              ...task,
              updatedAt: now(),
              subtasks: [...task.subtasks, { id: uid('sub'), title, done: false }],
            }
          : task,
      ),
    })),
}));
